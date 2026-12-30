// Contato do Geovani (gestor/desenvolvedor da plataforma) para
// fisioterapeutas com problema na plataforma e empresas interessadas
// (cursos, treinamento, agenciamento). É o mesmo número já usado na loja dele.
// Pacientes não usam este contato: agenda e confirmação vão sempre para
// o WhatsApp da fisioterapeuta que eles definiram no cadastro.
export const WHATSAPP_GEOVANI = '35998549075';

// Contatos públicos da clínica, exibidos no rodapé da página de entrada.
export const WHATSAPP_CLINICA = '5535984774932';
export const WHATSAPP_CLINICA_EXIBICAO = '(35) 98477-4932';
export const INSTAGRAM_CLINICA = 'vivermelhorfisioterapia';
export const EMAIL_CLINICA = 'contato@vmfisio.com.br';

export function urlWhatsAppClinica(mensagemPersonalizada?: string): string {
  const mensagem =
    mensagemPersonalizada ??
    'Olá, vim pelo site da Viver Melhor Fisioterapia e quero mais informações.';
  return `https://wa.me/${WHATSAPP_CLINICA}?text=${encodeURIComponent(mensagem)}`;
}

/** Ajuda para quem travou no acesso (esqueceu a senha, não achou o e-mail...). */
export function urlWhatsAppAjudaAcesso(): string {
  return urlWhatsAppClinica(
    'Olá, estou tentando entrar no site da Viver Melhor Fisioterapia e preciso de ajuda com minha senha.',
  );
}

export function urlWhatsAppGeovani(): string {
  const digitos = WHATSAPP_GEOVANI.replace(/\D/g, '');
  const numero = digitos.startsWith('55') ? digitos : `55${digitos}`;
  const mensagem =
    'Olá Geovani, sou fisioterapeuta/empresa e quero falar sobre a plataforma Viver Melhor Fisioterapia.';
  return `https://wa.me/${numero}?text=${encodeURIComponent(mensagem)}`;
}
