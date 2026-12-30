// Tradução de erros crus (Supabase/banco/rede, geralmente em inglês)
// para português simples, pensado para paciente idoso e para a equipe.
// Uso: setErro(traduzirErro(error)) ou `Erro ao salvar: ${traduzirErro(error)}`.
// O erro original continua no console para depuração.

interface ErroComDetalhes {
  message?: unknown;
  code?: unknown;
  status?: unknown;
}

function extrairMensagem(erro: unknown): string {
  if (typeof erro === 'string') return erro;
  if (erro instanceof Error) return erro.message;
  if (erro && typeof erro === 'object') {
    const mensagem = (erro as ErroComDetalhes).message;
    if (typeof mensagem === 'string') return mensagem;
  }
  return '';
}

function extrairCodigo(erro: unknown): string {
  if (erro && typeof erro === 'object') {
    const { code, status } = erro as ErroComDetalhes;
    if (typeof code === 'string' || typeof code === 'number') return String(code);
    if (typeof status === 'number') return String(status);
  }
  return '';
}

const AJUDA_WHATSAPP = 'Se precisar, peça ajuda pelo WhatsApp da clínica: (35) 98477-4932.';

export function traduzirErro(
  erro: unknown,
  mensagemPadrao = 'Algo não deu certo. Tente de novo em alguns instantes.',
): string {
  const original = extrairMensagem(erro).trim();
  const codigo = extrairCodigo(erro);
  const texto = original.toLowerCase();

  if (original) {
    // Mantém o original visível para quem depura, sem mostrar ao usuário.
    console.error('[erro traduzido]', codigo || '-', original);
  }

  // Rede / conexão
  if (
    texto.includes('failed to fetch') ||
    texto.includes('network') ||
    texto.includes('load failed') ||
    texto.includes('timeout') ||
    texto.includes('timed out') ||
    texto.includes('abort') ||
    texto.includes('err_internet') ||
    texto.includes('offline')
  ) {
    return 'Sem conexão com a internet no momento. Confira o Wi-Fi ou os dados móveis e tente de novo.';
  }

  // Login errado
  if (
    texto.includes('invalid login credentials') ||
    texto.includes('invalid_grant') ||
    texto.includes('invalid email or password')
  ) {
    return 'E-mail ou senha não conferem. Confira os dois e tente de novo. Se esqueceu a senha, toque em "Esqueci minha senha".';
  }

  // Cadastro repetido (conta)
  if (
    texto.includes('user already registered') ||
    texto.includes('already been registered') ||
    texto.includes('already exists') && texto.includes('user')
  ) {
    return 'Este e-mail já tem cadastro. Faça login ou, se esqueceu a senha, toque em "Esqueci minha senha".';
  }

  // Registro duplicado no banco
  if (codigo === '23505' || texto.includes('duplicate key')) {
    return 'Já existe um cadastro com esses dados. Confira antes de cadastrar de novo.';
  }

  // E-mail não confirmado / inválido
  if (texto.includes('email not confirmed')) {
    return `Seu e-mail ainda não foi confirmado. Abra a caixa de entrada do seu e-mail e toque no link que enviamos. ${AJUDA_WHATSAPP}`;
  }
  if (
    texto.includes('invalid email') ||
    texto.includes('unable to validate email') ||
    texto.includes('email address is invalid')
  ) {
    return 'Confira o e-mail digitado: ele parece incompleto ou com algum erro.';
  }

  // Senha fraca / igual à antiga
  if (
    texto.includes('password should be at least') ||
    texto.includes('weak password') ||
    texto.includes('password is too short')
  ) {
    return 'A senha está muito curta. Use pelo menos 6 caracteres.';
  }
  if (texto.includes('new password should be different')) {
    return 'A senha nova não pode ser igual à senha antiga. Escolha outra senha.';
  }

  // Link vencido / já usado (recuperação de senha)
  if (
    texto.includes('otp_expired') ||
    texto.includes('token has expired') ||
    texto.includes('link is invalid or has expired') ||
    texto.includes('email link is invalid')
  ) {
    return 'Este link venceu ou já foi usado. Peça um novo link em "Esqueci minha senha".';
  }

  // Muitas tentativas
  if (
    codigo === '429' ||
    texto.includes('rate limit') ||
    texto.includes('too many requests') ||
    texto.includes('over_email_send_rate_limit') ||
    texto.includes('for security purposes')
  ) {
    return 'Muitas tentativas em pouco tempo. Aguarde alguns minutos e tente de novo.';
  }

  // Sem permissão / sessão vencida
  if (
    codigo === '42501' ||
    codigo === '401' ||
    codigo === '403' ||
    texto.includes('permission denied') ||
    texto.includes('row-level security') ||
    texto.includes('row level security') ||
    texto.includes('not authorized') ||
    texto.includes('jwt expired') ||
    texto.includes('session expired') ||
    texto.includes('invalid jwt')
  ) {
    return `Você não tem permissão para fazer isso, ou sua sessão venceu. Saia e entre de novo. ${AJUDA_WHATSAPP}`;
  }

  // Dados incompletos / vínculo quebrado no banco
  if (codigo === '23502' || codigo === '23503' || codigo === '23514') {
    return 'Faltou alguma informação ou algum dado não confere. Confira os campos e tente de novo.';
  }

  // Cadastro desligado
  if (texto.includes('signup is disabled') || texto.includes('signups not allowed')) {
    return `O cadastro pelo site está pausado no momento. ${AJUDA_WHATSAPP}`;
  }

  // Mensagem já em português (nossas ou do banco): mantém como está.
  if (
    /[ãõçáéíóúâêôà]/.test(texto) ||
    texto.startsWith('erro ao') ||
    texto.startsWith('não foi possível') ||
    texto.startsWith('falha') ||
    texto.startsWith('confira') ||
    texto.startsWith('informe')
  ) {
    return original;
  }

  return `${mensagemPadrao} ${AJUDA_WHATSAPP}`;
}
