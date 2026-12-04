export class AppError extends Error {
    statusCode;
    code;
    details;
    constructor(statusCode, code, message, details) {
        super(message);
        this.name = 'AppError';
        this.statusCode = statusCode;
        this.code = code;
        this.details = details;
    }
}
export function createNotFoundError(message = 'Resource not found') {
    return new AppError(404, 'NOT_FOUND', message);
}
export function createValidationError(message, details) {
    return new AppError(400, 'VALIDATION_ERROR', message, details);
}
//# sourceMappingURL=errors.js.map