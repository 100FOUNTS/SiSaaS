interface Statement {
  start: number
  end: number
  tokens: string[]
}

// Scan statement boundaries without treating text inside strings, comments, or arrays as headers.
function statements(source: string): Statement[] {
  const result: Statement[] = []
  const lexer = /"""(?:\\[\s\S]|"(?!"")|[^"\\])*"""{1,3}|'''(?:'(?!'')|[^'])*'''{1,3}|"(?:\\[^\r\n]|[^"\\\r\n])*"|'[^'\r\n]*'|#[^\r\n]*|\r?\n|[ \t]+|[A-Za-z0-9_-]+|./g
  let tokens: string[] = []
  let start = 0
  let depth = 0
  for (const match of source.matchAll(lexer)) {
    const token = match[0]
    if (token === '\n' || token === '\r\n') {
      if (depth !== 0) continue
      const end = match.index + token.length
      if (tokens.length) result.push({ start, end, tokens })
      tokens = []
      start = end
    } else if (!/^[# \t]/.test(token)) {
      if (token === '[' || token === '{') depth++
      if (token === ']' || token === '}') depth--
      if (depth < 0 || token === '"' || token === "'") throw new Error('Invalid TOML statement')
      tokens.push(token)
    }
  }
  if (depth !== 0) throw new Error('Unclosed TOML statement')
  if (tokens.length) result.push({ start, end: source.length, tokens })
  return result
}

function stringValue(token: string): string {
  if (token.startsWith("'''")) return token.slice(3, -3).replace(/^\r?\n/, '')
  if (token.startsWith("'")) return token.slice(1, -1)
  if (!token.startsWith('"')) return token
  const body = token.startsWith('"""')
    ? token.slice(3, -3).replace(/^\r?\n/, '').replace(/\\[ \t]*\r?\n\s*/g, '')
    : token.slice(1, -1)
  return body.replace(/\\(?:U[\da-fA-F]{8}|u[\da-fA-F]{4}|.)/g, escape => {
    if (escape[1] === 'U' || escape[1] === 'u') return String.fromCodePoint(parseInt(escape.slice(2), 16))
    if (escape === '\\e') return '\x1b'
    return JSON.parse(`"${escape}"`) as string
  })
}

function keyPath(tokens: string[]): string[] {
  if (tokens.length % 2 === 0 || tokens.some((token, i) =>
    i % 2 ? token !== '.' : !/^(?:[A-Za-z0-9_-]+|".*"|'.*')$/.test(token))) {
    throw new Error('Invalid TOML key')
  }
  return tokens.filter((_, i) => i % 2 === 0).map(stringValue)
}

export function readCodexTable(source: string, name: string) {
  const owned: Statement[] = []
  let table: string[] = []
  let command: string | undefined
  let args: string[] = []
  let found = false
  for (const statement of statements(source)) {
    const { tokens } = statement
    if (tokens[0] === '[') {
      const brackets = tokens[1] === '[' ? 2 : 1
      table = keyPath(tokens.slice(brackets, -brackets))
      if (table[0] !== 'mcp_servers' || table[1] !== name) continue
      if (brackets === 2 || (table.length === 2 && found)) throw new Error('Conflicting MCP table')
      if (table.length === 2) found = true
      owned.push(statement)
      continue
    }

    const equals = tokens.indexOf('=')
    if (equals === -1) throw new Error('Invalid TOML assignment')
    const keys = keyPath(tokens.slice(0, equals))
    if (table[0] !== 'mcp_servers' || table[1] !== name) {
      // An inline mcp_servers value cannot coexist with an added [mcp_servers.<name>].
      if (
        (table.length === 0 && keys[0] === 'mcp_servers' && (keys.length === 1 || keys[1] === name)) ||
        (table.length === 1 && table[0] === 'mcp_servers' && keys[0] === name)
      ) throw new Error('MCP server uses an inline or dotted key')
      continue
    }

    owned.push(statement)
    if (table.length !== 2 || keys.length !== 1) continue
    const values = tokens.slice(equals + 1)
    if (keys[0] === 'command' && values.length === 1 && /^['"]/.test(values[0])) {
      command = stringValue(values[0])
    }
    if (keys[0] === 'args' && values[0] === '[' && values[values.length - 1] === ']') {
      args = values.slice(1, -1).filter(token => token !== ',').map(stringValue)
    }
  }
  return { owned, launch: command ? [command, ...args] : [] }
}

export function codexEntry(name: string, launch: string[], eol: string): string {
  const quote = (str: string) => JSON.stringify(str).replace(/\x7f/g, '\\u007F')
  return [
    `[mcp_servers.${name}]`,
    `command = ${quote(launch[0])}`,
    `args = [${launch.slice(1).map(quote).join(', ')}]`,
    '',
  ].join(eol)
}

export function editCodexTable(source: string, owned: Statement[], entry: string): string {
  if (!owned.length) {
    const separator = source && !source.endsWith('\n') ? (source.includes('\r\n') ? '\r\n' : '\n') : ''
    return source + separator + entry
  }
  let cursor = owned[0].end
  let result = source.slice(0, owned[0].start) + entry
  for (const statement of owned.slice(1)) {
    result += source.slice(cursor, statement.start)
    cursor = statement.end
  }
  return result + source.slice(cursor)
}
