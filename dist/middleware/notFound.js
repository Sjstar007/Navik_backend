import { createNotFoundError } from '../utils/errors.js';
export function notFoundHandler(req, _res, next) {
    next(createNotFoundError(`Route not found: ${req.method} ${req.originalUrl}`));
}
//# sourceMappingURL=notFound.js.map