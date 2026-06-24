const {
  findUserByPhone,
  verifyUserPassword,
} = require('./users');

function sanitizeUser(user) {
  return {
    id: user.id,
    phone: user.phone,
    nickname: user.nickname,
    role: user.role,
    status: user.status,
  };
}

function loginWithPassword(db, phone, password) {
  const user = findUserByPhone(db, phone);

  if (!user || !verifyUserPassword(user, password)) {
    throw new Error('invalid_credentials');
  }

  if (user.status !== 'active') {
    throw new Error('account_disabled');
  }

  return {
    user: sanitizeUser(user),
  };
}

module.exports = {
  loginWithPassword,
  sanitizeUser,
};
