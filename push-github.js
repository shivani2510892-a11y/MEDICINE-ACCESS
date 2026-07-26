const { execFileSync } = require('child_process');

const repoDir = 'c:\\Users\\Shivani\\OneDrive\\Desktop\\medicine_oldpl';
const gitPath = 'C:\\Program Files\\Git\\bin\\git.exe';
const remoteUrl = 'https://github.com/shivani2510892-a11y/MEDICINE-ACCESS.git';

function run(args, options = {}) {
  console.log('> git', args.join(' '));
  return execFileSync(gitPath, args, { cwd: repoDir, stdio: 'inherit', ...options });
}

function runCapture(args) {
  return execFileSync(gitPath, args, { cwd: repoDir, encoding: 'utf8' }).trim();
}

try {
  run(['status', '--short']);
} catch (error) {
  run(['init']);
}

try {
  run(['remote', 'get-url', 'origin']);
} catch (error) {
  run(['remote', 'add', 'origin', remoteUrl]);
}

run(['remote', 'set-url', 'origin', remoteUrl]);
run(['config', 'user.name', 'Shivani']);
run(['config', 'user.email', 'shivani@example.com']);
run(['add', '.']);
try {
  run(['commit', '-m', 'Initial backend and frontend API integration']);
} catch (error) {
  console.log('Commit skipped because there were no changes or Git identity is already configured.');
}

try {
  const branches = runCapture(['branch', '--show-current']);
  if (!branches) {
    run(['branch', '-M', 'main']);
  } else if (branches !== 'main') {
    run(['branch', '-M', 'main']);
  }
} catch (error) {
  run(['branch', '-M', 'main']);
}

try {
  run(['push', '-u', 'origin', 'main']);
  console.log('Push completed successfully.');
} catch (error) {
  console.error('Push failed.');
  process.exit(1);
}
