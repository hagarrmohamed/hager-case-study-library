export class ConflictError extends Error {
  constructor() {
    super('This record was changed somewhere else (another tab or device) since you opened it.');
    this.name = 'ConflictError';
  }
}
