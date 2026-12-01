const nodemailer = require('nodemailer');

const createTransport = () => {
  if (!process.env.SMTP_HOST || !process.env.SMTP_USER || !process.env.SMTP_PASS) {
    return null;
  }

  return nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 587),
    secure: process.env.SMTP_SECURE === 'true',
    auth: {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS,
    },
  });
};

const sendPasswordResetOtp = async (email, otp) => {
  const transport = createTransport();
  if (!transport) return false;

  await transport.sendMail({
    from: process.env.EMAIL_FROM || 'ReliefLink <no-reply@relieflink.local>',
    to: email,
    subject: 'Your ReliefLink password reset OTP',
    text: `Your password reset OTP is ${otp}. It expires in 5 minutes.`,
    html: `
      <p>Your password reset OTP is:</p>
      <p style="font-size:24px;font-weight:bold;letter-spacing:4px">${otp}</p>
      <p>This OTP expires in 5 minutes. If you did not request it, ignore this email.</p>
    `,
  });
  return true;
};

module.exports = { sendPasswordResetOtp };
