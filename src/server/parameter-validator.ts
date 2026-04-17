export class ParameterValidator {
  static readonly MAX_LIMIT = 1000;

  static validatePagination(limit: number, offset: number): void {
    if (!Number.isInteger(limit) || limit <= 0) {
      throw new Error('invalid parameter: limit must be a positive integer');
    }
    if (limit > ParameterValidator.MAX_LIMIT) {
      throw new Error(`invalid parameter: limit must not exceed ${ParameterValidator.MAX_LIMIT}`);
    }
    if (!Number.isInteger(offset) || offset < 0) {
      throw new Error('invalid parameter: offset must be a non-negative integer');
    }
  }

  static validateQuery(query: string): void {
    if (typeof query !== 'string' || query.trim().length === 0) {
      throw new Error('invalid parameter: query must be a non-empty string');
    }
  }

  static validateSource(source: string, validSources: string[]): void {
    if (!validSources.includes(source)) {
      throw new Error(`invalid parameter: unknown source '${source}'`);
    }
  }

  static validateType(type: string, validTypes: string[]): void {
    if (!validTypes.includes(type)) {
      throw new Error(`invalid parameter: unknown type '${type}'`);
    }
  }

  static validateSourceName(name: string): void {
    if (typeof name !== 'string' || name.trim().length === 0) {
      throw new Error('invalid parameter: name must be a non-empty string');
    }
    if (name.length > 255) {
      throw new Error('invalid parameter: name must not exceed 255 characters');
    }
  }
}
