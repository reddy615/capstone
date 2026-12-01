const express = require('express');
const jwt = require('jsonwebtoken');
const crypto = require('node:crypto');
const rateLimit = require('express-rate-limit');
const User = require('../models/User');
const { PUBLIC_REGISTRATION_ROLES, APPROVAL_REQUIRED_ROLES } = require('../utils/roles');
const { protect } = require('../middleware/authMiddleware');
const AppError = require('../utils/appError');
const { sendPasswordResetOtp } = require('../services/emailService');

const router = express.Router();
const OTP_TTL_MS = 5 * 60 * 1000;
const RESEND_COOLDOWN_MS = 60 * 1000;
const RESET_AUTH_TTL_MS = 10 * 60 * 1000;
const MAX_OTP_ATTEMPTS = 5;

const resetRequestLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { success: false, message: 'Too many password reset requests. Please try again later.' },
});

const otpLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { success: false, message: 'Too many verification attempts. Please try again later.' },
});

const hashResetValue = (value) => crypto.createHash('sha256')
  .update(`${process.env.RESET_TOKEN_PEPPER || 'relieflink-reset-development-pepper'}:${value}`)
  .digest('hex');

const findUserWithResetFields = async (email) => {
  let query = User.findOne({ email });
  if (query && typeof query.select === 'function') {
    query = query.select('+resetOtpHash +resetOtpExpires +resetOtpAttempts +resetOtpResendAt +resetAuthorizationHash +resetAuthorizationExpires');
  }
  return await query;
};

const safeResetMessage = 'If an account exists for that email, a 6-digit OTP has been sent.';

const isStrongPassword = (password) => (
  typeof password === 'string'
  && password.length >= 8
  && /[a-z]/.test(password)
  && /[A-Z]/.test(password)
  && /\d/.test(password)
);

router.post('/forgot-password', resetRequestLimiter, async (req, res, next) => {
  try {
    const email = typeof req.body?.email === 'string'
      ? req.body.email.trim().toLowerCase()
      : '';

    if (!email) {
      return res.status(200).json({ success: true, message: safeResetMessage });
    }

    const user = await findUserWithResetFields(email);
    if (user) {
      const now = Date.now();
      if (user.resetOtpResendAt && new Date(user.resetOtpResendAt).getTime() > now) {
        const retryAfterSeconds = Math.ceil(
          (new Date(user.resetOtpResendAt).getTime() - now) / 1000
        );
        return res.status(200).json({
          success: true,
          message: safeResetMessage,
          retryAfterSeconds,
        });
      }

      const otp = crypto.randomInt(100000, 1000000).toString();
      user.resetOtpHash = hashResetValue(otp);
      user.resetOtpExpires = new Date(now + OTP_TTL_MS);
      user.resetOtpAttempts = 0;
      user.resetOtpResendAt = new Date(now + RESEND_COOLDOWN_MS);
      user.resetAuthorizationHash = null;
      user.resetAuthorizationExpires = null;
      await user.save();

      try {
        await sendPasswordResetOtp(email, otp);
      } catch (error) {
        return next(error);
      }
    }

    return res.status(200).json({ success: true, message: safeResetMessage });
  } catch (error) {
    next(error);
  }
});

router.post('/verify-reset-otp', otpLimiter, async (req, res, next) => {
  try {
    const email = typeof req.body?.email === 'string'
      ? req.body.email.trim().toLowerCase()
      : '';
    const otp = typeof req.body?.otp === 'string' ? req.body.otp.trim() : '';

    if (!email || !/^\d{6}$/.test(otp)) {
      return next(new AppError('Please enter a valid 6-digit OTP.', 400));
    }

    const user = await findUserWithResetFields(email);
    if (
      !user
      || !user.resetOtpHash
      || !user.resetOtpExpires
      || new Date(user.resetOtpExpires).getTime() <= Date.now()
    ) {
      return next(new AppError('OTP is invalid or has expired.', 400));
    }

    if ((user.resetOtpAttempts || 0) >= MAX_OTP_ATTEMPTS) {
      user.resetOtpHash = null;
      user.resetOtpExpires = null;
      user.resetOtpAttempts = 0;
      await user.save();
      return next(new AppError('Too many incorrect attempts. Request a new OTP.', 429));
    }

    const suppliedHash = hashResetValue(otp);
    const storedHash = Buffer.from(user.resetOtpHash, 'hex');
    const suppliedHashBuffer = Buffer.from(suppliedHash, 'hex');
    const isMatch = storedHash.length === suppliedHashBuffer.length
      && crypto.timingSafeEqual(storedHash, suppliedHashBuffer);

    if (!isMatch) {
      user.resetOtpAttempts = (user.resetOtpAttempts || 0) + 1;
      await user.save();
      return next(new AppError('Invalid OTP.', 400));
    }

    const resetToken = crypto.randomBytes(32).toString('hex');
    user.resetAuthorizationHash = hashResetValue(resetToken);
    user.resetAuthorizationExpires = new Date(Date.now() + RESET_AUTH_TTL_MS);
    user.resetOtpHash = null;
    user.resetOtpExpires = null;
    user.resetOtpAttempts = 0;
    await user.save();

    res.status(200).json({
      success: true,
      resetToken,
      message: 'OTP verified successfully.',
    });
  } catch (error) {
    next(error);
  }
});

router.post('/reset-password', otpLimiter, async (req, res, next) => {
  try {
    const email = typeof req.body?.email === 'string'
      ? req.body.email.trim().toLowerCase()
      : '';
    const resetToken = typeof req.body?.resetToken === 'string'
      ? req.body.resetToken
      : '';
    const password = req.body?.password;
    const confirmPassword = req.body?.confirmPassword;

    if (!isStrongPassword(password)) {
      return next(new AppError(
        'Password must be at least 8 characters and include uppercase, lowercase, and a number.',
        400
      ));
    }
    if (password !== confirmPassword) {
      return next(new AppError('Passwords do not match.', 400));
    }
    if (!email || !resetToken) {
      return next(new AppError('Reset authorization is invalid or expired.', 400));
    }

    const user = await findUserWithResetFields(email);
    if (
      !user
      || !user.resetAuthorizationHash
      || !user.resetAuthorizationExpires
      || new Date(user.resetAuthorizationExpires).getTime() <= Date.now()
    ) {
      return next(new AppError('Reset authorization is invalid or expired.', 400));
    }

    const suppliedHash = hashResetValue(resetToken);
    const storedHash = Buffer.from(user.resetAuthorizationHash, 'hex');
    const suppliedHashBuffer = Buffer.from(suppliedHash, 'hex');
    const isMatch = storedHash.length === suppliedHashBuffer.length
      && crypto.timingSafeEqual(storedHash, suppliedHashBuffer);
    if (!isMatch) {
      return next(new AppError('Reset authorization is invalid or expired.', 400));
    }

    if (await user.matchPassword(password)) {
      return next(new AppError('New password must be different from your current password.', 400));
    }

    user.password = password;
    user.passwordChangedAt = new Date();
    user.resetOtpHash = null;
    user.resetOtpExpires = null;
    user.resetOtpAttempts = 0;
    user.resetOtpResendAt = null;
    user.resetAuthorizationHash = null;
    user.resetAuthorizationExpires = null;
    await user.save();

    res.status(200).json({
      success: true,
      message: 'Password reset successful.',
    });
  } catch (error) {
    next(error);
  }
});

const generateToken = (id) => {
  return jwt.sign({ id }, process.env.JWT_SECRET, {
    expiresIn: process.env.JWT_EXPIRES_IN || '7d',
  });
};

router.post('/register', async (req, res, next) => {
  try {
    const { name, email, password, role, phone } = req.body || {};
    const normalizedName = typeof name === 'string' ? name.trim() : '';
    const normalizedEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';

    if (!normalizedName || !normalizedEmail || typeof password !== 'string' || !password) {
      return next(new AppError('Name, email, and password are required', 400));
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      return next(new AppError('Please provide a valid email address', 400));
    }

    if (password.length < 6) {
      return next(new AppError('Password must be at least 6 characters', 400));
    }

    if (!role) {
      return next(new AppError('Role is required', 400));
    }

    if (typeof role !== 'string' || !PUBLIC_REGISTRATION_ROLES.includes(role)) {
      return next(new AppError('Invalid role for public registration', 400));
    }

    const existingUser = await User.findOne({ email: normalizedEmail });
    if (existingUser) {
      return next(new AppError('User already exists', 400));
    }

    const user = await User.create({
      name: normalizedName,
      email: normalizedEmail,
      password,
      role,
      approvalStatus: APPROVAL_REQUIRED_ROLES.includes(role) ? 'pending' : 'not_required',
      phone: phone || '',
    });

    const response = {
      success: true,
      approvalStatus: user.approvalStatus,
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
        approvalStatus: user.approvalStatus,
      },
    };

    if (user.approvalStatus === 'pending') {
      response.message = 'Registration submitted. Admin approval is required before operational access.';
    } else {
      response.token = generateToken(user._id);
    }

    res.status(201).json(response);
  } catch (error) {
    next(error);
  }
});

router.post('/login', async (req, res, next) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return next(new AppError('Email and password are required', 400));
    }

    const user = await User.findOne({ email: email.toLowerCase() });
    if (!user) {
      return next(new AppError('Invalid email or password', 401));
    }

    const isMatch = await user.matchPassword(password);
    if (!isMatch) {
      return next(new AppError('Invalid email or password', 401));
    }

    if (APPROVAL_REQUIRED_ROLES.includes(user.role) && user.approvalStatus !== 'approved') {
      return next(new AppError(
        user.approvalStatus === 'rejected' ? 'Your account was not approved.' : 'Your account is pending admin approval.',
        403
      ));
    }

    const token = generateToken(user._id);

    res.status(200).json({
      success: true,
      token,
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
        approvalStatus: user.approvalStatus,
      },
    });
  } catch (error) {
    next(error);
  }
});

router.get('/me', protect, async (req, res, next) => {
  try {
    res.status(200).json({
      success: true,
      user: {
        id: req.user._id,
        name: req.user.name,
        email: req.user.email,
        role: req.user.role,
        approvalStatus: req.user.approvalStatus,
        phone: req.user.phone,
        createdAt: req.user.createdAt,
      },
    });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
