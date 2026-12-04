import { createValidationError } from '../utils/errors.js';
export function validateRequest(schemas) {
    return (req, _res, next) => {
        try {
            if (schemas.params) {
                req.params = schemas.params.parse(req.params);
            }
            if (schemas.query) {
                req.query = schemas.query.parse(req.query);
            }
            if (schemas.body) {
                req.body = schemas.body.parse(req.body);
            }
            next();
        }
        catch (error) {
            next(createValidationError('Request validation failed', error));
        }
    };
}
//# sourceMappingURL=validate.js.map