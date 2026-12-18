import path from 'node:path';

export function validateSyncTarget(host, directory) {
  if (!/^(?:[\w][\w.-]*@)?(?:[\w][\w.-]*|\[[a-fA-F0-9:]+\])$/.test(host)) {
    throw new Error('Invalid sync SSH destination');
  }
  if (!directory.startsWith('/') || path.posix.resolve(directory) === '/' ||
      directory.includes('\0') || /(?:^|\/)\.\.(?:\/|$)/.test(directory)) {
    throw new Error('Sync directory must be an absolute path below root');
  }
}

export function quoteRemoteArg(value) {
  return "'" + value.replaceAll("'", "'\\''") + "'";
}

export function quoteRsyncShellArgs(args) {
  return args.map((arg) => "'" + arg.replaceAll("'", "''") + "'").join(' ');
}

export function remoteListCommand(directory) {
  const target = quoteRemoteArg(directory);
  return `mkdir -p -- ${target} && df -B1 --output=avail -- ${target} && printf '\\000' && find ${target} -maxdepth 1 -type f -name '*.m4a' -printf '%s\\0%f\\0'`;
}

export function parseRemoteState(stdout) {
  const output = new TextDecoder('utf-8', { fatal: true }).decode(stdout);
  const [df, ...fields] = output.split('\0');
  const bytes = /\n\s*(-?\d+)\s*$/.exec(df);
  const availBytes = bytes ? Number(bytes[1]) : NaN;
  if (!Number.isSafeInteger(availBytes) || fields.length % 2 !== 1 || fields.pop() !== '') {
    throw new Error('Invalid sync inventory');
  }
  const remoteFiles = new Map();
  for (let i = 0; i < fields.length; i += 2) {
    const [size, name] = fields.slice(i, i + 2);
    if (!/^\d+$/.test(size) || !Number.isSafeInteger(Number(size)) ||
        name.includes('/') || !name.endsWith('.m4a') || remoteFiles.has(name)) {
      throw new Error('Invalid sync inventory entry');
    }
    remoteFiles.set(name, Number(size));
  }
  return { availBytes, remoteFiles };
}

export function remoteDeleteCommand(directory, names) {
  const targets = names.map((name) => {
    if (name.includes('/') || name.includes('\0') || !name.endsWith('.m4a')) {
      throw new Error('Invalid sync cache filename');
    }
    return quoteRemoteArg(path.posix.join(directory, name));
  });
  return `rm -f -- ${targets.join(' ')}`;
}
