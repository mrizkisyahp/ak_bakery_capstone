const Joi = require('joi');
const { UUID_REGEX } = require('../utils/query.util');

const validate = (schema, { stripUnknown = false } = {}) => (req, res, next) => {
  const { error, value } = schema.validate(req.body, {
    abortEarly: false,
    stripUnknown,
  });

  if (error) {
    error.isJoi = true;
    return next(error);
  }

  req.body = value;
  next();
};

const validateQuery = (schema, { stripUnknown = false } = {}) => (req, res, next) => {
  const { error, value } = schema.validate(req.query, {
    abortEarly: false,
    stripUnknown,
  });

  if (error) {
    error.isJoi = true;
    return next(error);
  }

  req.validatedQuery = value;
  return next();
};

const validateUuidParam = (paramName = 'id', label = 'resource') => {
  const schema = Joi.string().pattern(UUID_REGEX).lowercase().required().messages({
    'string.base': `ID ${label} tidak valid.`,
    'string.pattern.base': `Format ID ${label} harus berupa UUID yang valid.`,
    'any.required': `ID ${label} wajib diisi.`,
  });

  return (req, res, next) => {
    const { error, value } = schema.validate(req.params[paramName], {
      abortEarly: false,
    });

    if (error) {
      error.isJoi = true;
      return next(error);
    }

    req.params[paramName] = value;
    return next();
  };
};

const emptyQuerySchema = Joi.object({}).unknown(false).messages({
  'object.unknown': 'Parameter query "{#label}" tidak diizinkan.',
});

validate.validateQuery = validateQuery;
validate.validateUuidParam = validateUuidParam;
validate.emptyQuerySchema = emptyQuerySchema;

module.exports = validate;