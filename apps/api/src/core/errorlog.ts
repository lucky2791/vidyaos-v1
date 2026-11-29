export interface LoggedError { at: string; method: string; route: string; message: string }

/** The last unexpected errors since the server started, for the platform's System health screen. */
export class ErrorLog {
  private items: LoggedError[] = [];

  add(method: string, route: string, err: unknown) {
    // First line only: database errors can carry row values further down.
    const message = String((err as Error)?.message ?? err).split('\n')[0]!.slice(0, 200);
    this.items.unshift({ at: new Date().toISOString(), method, route, message });
    this.items.length = Math.min(this.items.length, 30);
  }

  list() {
    return this.items;
  }
}
