type LogLevel = 'info' | 'warn' | 'error'
type LogFields = Record<string, string | number | boolean | null | undefined | string[]>

function redact(value: string) {
  return value
    .replace(/(postgres(?:ql)?:\/\/)[^@\s]+@/gi, '$1[REDACTED]@')
    .replace(/\bBearer\s+[^\s,;]+/gi, 'Bearer [REDACTED]')
    .replace(/([?&](?:token|signature|x-amz-signature|x-amz-credential|awsaccesskeyid)=)[^&\s]+/gi, '$1[REDACTED]')
    .replace(/((?:secret|token|password|credential|authorization|access[_-]?key|api[_-]?key)\s*[:=]\s*)(?:"[^"]*"|'[^']*'|[^\s,;]+)/gi, '$1[REDACTED]')
}

function safeError(error: unknown) {
  if (error instanceof Error) {
    return {
      name: error.name,
      message: redact(error.message),
      ...(error.stack ? { stack: redact(error.stack) } : {}),
    }
  }
  return { name: 'UnknownError', message: redact(String(error)) }
}

function write(level: LogLevel, event: string, fields: LogFields = {}, error?: unknown) {
  const record = {
    timestamp: new Date().toISOString(),
    level,
    event,
    ...fields,
    ...(error === undefined ? {} : { error: safeError(error) }),
  }
  const line = JSON.stringify(record)
  if (level === 'error') console.error(line)
  else if (level === 'warn') console.warn(line)
  else console.info(line)
}

export const logger = {
  info: (event: string, fields?: LogFields) => write('info', event, fields),
  warn: (event: string, fields?: LogFields) => write('warn', event, fields),
  error: (event: string, error: unknown, fields?: LogFields) => write('error', event, fields, error),
}
