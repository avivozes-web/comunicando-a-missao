export function cpfDigits(value: string): string {
  return value.replace(/\D/g, '')
}

export function formatCpf(value: string): string {
  const d = cpfDigits(value).slice(0, 11)
  return d
    .replace(/^(\d{3})(\d)/, '$1.$2')
    .replace(/^(\d{3})\.(\d{3})(\d)/, '$1.$2.$3')
    .replace(/\.(\d{3})(\d)/, '.$1-$2')
}

// O login por CPF usa um e-mail escondido derivado do CPF. O CPF não vai para o banco em texto.
export async function cpfEmail(cpf: string): Promise<string> {
  const data = new TextEncoder().encode('mjcentral:' + cpfDigits(cpf))
  const buf = await crypto.subtle.digest('SHA-256', data)
  const hex = Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('')
  return `c${hex.slice(0, 32)}@central.missaojosue.com.br`
}
