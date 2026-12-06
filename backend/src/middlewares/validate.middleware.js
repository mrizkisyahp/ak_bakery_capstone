const validate = (schema, { stripUnknown = true } = {}) => (req, res, next) => {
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

module.exports = validate;