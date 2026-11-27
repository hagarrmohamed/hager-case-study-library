// Runs the real migration in an in-memory Postgres (PGlite) with Supabase
// stubs, then checks what each kind of user can and cannot see.
//   deno test --allow-read --allow-env --allow-net=registry.npmjs.org database/tests/rls.test.ts
import { PGlite } from "npm:@electric-sql/pglite@0.2.17";
import { assert, assertEquals, assertRejects } from "jsr:@std/assert@1";

const here = new URL(".", import.meta.url);
const stubs = await Deno.readTextFile(new URL("supabase_stubs.sql", here));
const migration = await Deno.readTextFile(new URL("../migrations/001_init.sql", here));

const OWNER = "00000000-0000-4000-8000-000000000001";
const CLIENT = "00000000-0000-4000-8000-000000000002";
const STRANGER = "00000000-0000-4000-8000-000000000003";

const db = new PGlite();
await db.exec(stubs);
await db.exec(migration);
await db.exec(migration); // must be re-runnable
await db.exec(`insert into auth.users values
  ('${OWNER}','owner@example.com'),('${CLIENT}','Client@Example.com'),('${STRANGER}','other@example.com');
  insert into public.workspace_owner(user_id) values ('${OWNER}');`);

type Who = "owner" | "client" | "stranger" | "anon" | "admin";
async function as<T>(who: Who, fn: () => Promise<T>): Promise<T> {
  await db.exec("reset role");
  const ids: Record<string, [string, string]> = {
    owner: [OWNER, "owner@example.com"], client: [CLIENT, "client@example.com"],
    stranger: [STRANGER, "other@example.com"],
  };
  if (who === "admin") return await fn();
  if (who === "anon") {
    await db.query("select set_config('request.jwt.claim.sub','',false), set_config('request.jwt.claims','',false)");
    await db.exec("set role anon");
  } else {
    const [id, email] = ids[who];
    await db.query("select set_config('request.jwt.claim.sub',$1,false), set_config('request.jwt.claims',$2,false)",
      [id, JSON.stringify({ sub: id, email, role: "authenticated" })]);
    await db.exec("set role authenticated");
  }
  try { return await fn(); } finally { await db.exec("reset role"); }
}
const rows = async (sql: string, p: unknown[] = []) => (await db.query(sql, p)).rows as Record<string, unknown>[];
const count = async (sql: string) => Number((await rows(sql))[0].n);

// ---- owner builds a workspace -------------------------------------------------
const ids = await as("owner", async () => {
  const [ind] = await rows("insert into industries(name) values ('Dental') returning id");
  const [exp] = await rows("insert into experiments(industry_id,title,data) values ($1,'Hook test','{\"problem_what\":\"secret internal note\"}') returning id", [ind.id]);
  const [cr] = await rows("insert into creatives(industry_id,name) values ($1,'UGC 1') returning id", [ind.id]);
  await rows("insert into record_links(a_type,a_id,b_type,b_id) values ('creative',$1,'experiment',$2)", [cr.id, exp.id]);
  const mk = async (aud: string, st: string) =>
    (await rows("insert into case_study_versions(experiment_id,audience,status,title) values ($1,$2,$3,'cs') returning id", [exp.id, aud, st]))[0].id as string;
  const vPublic = await mk("public", "published");
  const vClient = await mk("client", "published");
  const vDraft = await mk("public", "draft");
  for (const [v, aud, slug] of [[vPublic, "public", "pub"], [vClient, "client", "cli"]]) {
    await rows("insert into published_case_studies(id,audience,slug,title) values ($1,$2,$3,'t')", [v, aud, slug]);
  }
  const [share] = await rows("insert into client_shares(name,client_email) values ('Acme','client@example.com') returning id");
  await rows("insert into client_share_items(share_id,version_id) values ($1,$2)", [share.id, vClient]);
  // storage objects are created by the storage API in real Supabase; insert directly here
  await rows(`insert into storage.objects(bucket_id,name) values
    ('private-files','evidence/a.png'),('published-media',$1),('published-media',$2),('published-media',$3),
    ('published-media','not-a-uuid/x.png')`, [`${vPublic}/a.png`, `${vClient}/b.png`, `${vDraft}/c.png`]);
  return { ind: ind.id as string, exp: exp.id as string, cr: cr.id as string, vPublic, vClient, vDraft, share: share.id as string };
});

const visiblePublished = (who: Who) => as(who, async () =>
  (await rows("select slug from published_case_studies order by slug")).map((r) => r.slug));
const visibleObjects = (who: Who) => as(who, async () =>
  (await rows("select bucket_id||'/'||name as k from storage.objects order by 1")).map((r) => String(r.k)));

Deno.test("owner sees and edits everything", async () => {
  await as("owner", async () => {
    assertEquals(await count("select count(*) n from industries"), 1);
    assertEquals(await count("select count(*) n from case_study_versions"), 3);
    assertEquals(await count("select count(*) n from storage.objects"), 5);
    assertEquals(await count("select count(*) n from published_case_studies"), 2);
  });
});

Deno.test("anonymous visitors: no private tables, only public published rows and media", async () => {
  for (const t of ["industries", "experiments", "attachments", "case_study_versions", "client_shares", "settings", "workspace_owner"]) {
    await assertRejects(() => as("anon", () => rows(`select * from ${t}`)), Error, "permission denied");
  }
  assertEquals(await visiblePublished("anon"), ["pub"]);
  assertEquals(await visibleObjects("anon"), [`published-media/${ids.vPublic}/a.png`]);
  await assertRejects(() => as("anon", () => rows("insert into published_case_studies(id,audience,slug,title) values ($1,'public','x','x')", [ids.vDraft])));
  await assertRejects(() => as("anon", () => rows("insert into storage.objects(bucket_id,name) values ('private-files','x')")));
});

Deno.test("a signed-in stranger cannot read or write private data", async () => {
  await as("stranger", async () => {
    for (const t of ["industries", "experiments", "experiment_revisions", "attachments", "case_study_versions", "client_shares", "client_share_items", "record_links"]) {
      assertEquals(await count(`select count(*) n from ${t}`), 0, t);
    }
  });
  await assertRejects(() => as("stranger", () => rows("insert into industries(name) values ('x')")), Error, "row-level security");
  await assertRejects(() => as("stranger", () => rows(`insert into workspace_owner(user_id) values ('${STRANGER}')`)));
  const upd = await as("stranger", () => rows("update experiments set title='pwned' returning id"));
  assertEquals(upd.length, 0);
  assertEquals(await visiblePublished("stranger"), ["pub"]);
  assertEquals(await visibleObjects("stranger"), [`published-media/${ids.vPublic}/a.png`]);
  await assertRejects(() => as("stranger", () => rows("delete from storage.objects where bucket_id='published-media' returning id")).then((r) => { if (r.length === 0) throw new Error("none"); }));
});

Deno.test("a client sees only what is shared with them (email match is case-insensitive)", async () => {
  assertEquals(await visiblePublished("client"), ["cli", "pub"]);
  assertEquals(await visibleObjects("client"), [`published-media/${ids.vClient}/b.png`, `published-media/${ids.vPublic}/a.png`].sort());
  await as("client", async () => {
    assertEquals(await count("select count(*) n from client_shares"), 1);
    assertEquals(await count("select count(*) n from client_share_items"), 1);
    assertEquals(await count("select count(*) n from experiments"), 0);
    assertEquals(await count("select count(*) n from case_study_versions"), 0);
  });
});

Deno.test("revoked and expired shares stop working immediately", async () => {
  await as("owner", () => rows("update client_shares set revoked=true where id=$1", [ids.share]));
  assertEquals(await visiblePublished("client"), ["pub"]);
  assertEquals(await visibleObjects("client"), [`published-media/${ids.vPublic}/a.png`]);
  await as("owner", () => rows("update client_shares set revoked=false, expires_at=now() - interval '1 minute' where id=$1", [ids.share]));
  assertEquals(await visiblePublished("client"), ["pub"]);
  await as("owner", () => rows("update client_shares set expires_at=now() + interval '1 day' where id=$1", [ids.share]));
  assertEquals(await visiblePublished("client"), ["cli", "pub"]);
});

Deno.test("unpublishing removes public access to the row and its media", async () => {
  await as("owner", () => rows("delete from published_case_studies where id=$1", [ids.vPublic]));
  assertEquals(await visiblePublished("anon"), []);
  assertEquals(await visibleObjects("anon"), []);
});

Deno.test("experiment edits keep a revision; deletes clean cross references", async () => {
  await as("owner", async () => {
    await rows("update experiments set title='Hook test v2' where id=$1", [ids.exp]);
    await rows("update experiments set title='Hook test v3' where id=$1", [ids.exp]);
    const revs = await rows("select snapshot->>'title' t from experiment_revisions where experiment_id=$1", [ids.exp]);
    assertEquals(revs.map((r) => r.t), ["Hook test"]); // throttled to one per 10 min
    assertEquals(await count("select count(*) n from record_links"), 1);
    await rows("delete from experiments where id=$1", [ids.exp]);
    assertEquals(await count("select count(*) n from record_links"), 0);
    assertEquals(await count("select count(*) n from experiment_revisions"), 0);
  });
});

Deno.test("only one workspace owner can exist", async () => {
  await assertRejects(() => as("admin", () => rows(`insert into workspace_owner(user_id) values ('${CLIENT}')`)));
  assert(true);
});
