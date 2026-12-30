// Manage admin accounts from the server's terminal. There is no public signup.
//
//   node scripts/createAdmin.js --list
//   node scripts/createAdmin.js <username>
//   node scripts/createAdmin.js <username> --reset-password
//
// The password is typed at a hidden prompt, so it never reaches the code,
// git or your shell history.
const path = require('path');
const readline = require('readline');
const mongoose = require('mongoose');
const dotenv = require('dotenv');
const Admin = require('../models/Admin');
const { assertRequiredEnv } = require('../config/env');

const MIN_PASSWORD_LENGTH = 12;

const askHidden = (question) =>
  new Promise((resolve, reject) => {
    if (!process.stdin.isTTY) {
      reject(new Error('Run this in an interactive terminal (with ssh, use ssh -t).'));
      return;
    }
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    rl.on('SIGINT', () => {
      rl.close();
      reject(new Error('Cancelled.'));
    });
    rl.question(question, (answer) => {
      rl.close();
      process.stdout.write('\n');
      resolve(answer);
    });
    rl._writeToOutput = () => {}; // do not echo what is typed
  });

const askNewPassword = async () => {
  const password = await askHidden('New password (hidden): ');
  if (password.length < MIN_PASSWORD_LENGTH) {
    throw new Error(`Use at least ${MIN_PASSWORD_LENGTH} characters.`);
  }
  if (password !== (await askHidden('Repeat password: '))) {
    throw new Error('The passwords do not match.');
  }
  return password;
};

const main = async () => {
  const args = process.argv.slice(2);
  const username = args.find((arg) => !arg.startsWith('--'));
  const list = args.includes('--list');
  if (!list && !username) {
    throw new Error('Usage: node scripts/createAdmin.js <username> [--reset-password] | --list');
  }

  dotenv.config({ path: path.join(__dirname, '../.env') });
  assertRequiredEnv();
  await mongoose.connect(process.env.MONGODB_URI);

  if (list) {
    const admins = await Admin.find().select('username role createdAt');
    admins.forEach((a) => console.log(`${a.username}  role=${a.role}  created=${a.createdAt?.toISOString() || 'unknown'}`));
    console.log(`${admins.length} admin account(s).`);
    return;
  }

  const existing = await Admin.findOne({ username });
  if (args.includes('--reset-password')) {
    if (!existing) throw new Error(`No admin called "${username}".`);
    existing.password = await askNewPassword();
    await existing.save();
    console.log(`Password changed for "${username}".`);
    return;
  }

  if (existing) throw new Error(`"${username}" already exists. Use --reset-password to change the password.`);
  await Admin.create({ username, password: await askNewPassword() });
  console.log(`Admin "${username}" created.`);
};

main()
  .catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
