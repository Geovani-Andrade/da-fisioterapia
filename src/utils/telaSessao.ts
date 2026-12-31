// Lembrar onde a pessoa estava NESTA sessão do navegador.
//
// sessionStorage dura enquanto a aba/sessão vive: recarregar a página ou
// sair para outro app e voltar (o celular pode recarregar a página ao
// retornar) mantém a tela e o formulário aberto. Fechar o navegador e
// abrir de novo limpa o sessionStorage, e o site volta ao Início do
// papel — preferência do Geovani. Nunca guardar senha aqui: só o nome
// da tela/formulário aberto.
const PREFIXO = 'vm_tela_sessao_';

export function lerTelaSessao(chave: string): string | null {
  try {
    return window.sessionStorage.getItem(PREFIXO + chave);
  } catch {
    return null;
  }
}

export function gravarTelaSessao(chave: string, valor: string | null): void {
  try {
    if (valor === null) window.sessionStorage.removeItem(PREFIXO + chave);
    else window.sessionStorage.setItem(PREFIXO + chave, valor);
  } catch {
    // aparelho sem armazenamento: segue sem lembrar a tela
  }
}

/** true se este formulário estava aberto nesta sessão. */
export function formularioEstavaAberto(chave: string): boolean {
  return lerTelaSessao(chave) === 'aberto';
}

export function gravarFormularioAberto(chave: string, aberto: boolean): void {
  gravarTelaSessao(chave, aberto ? 'aberto' : null);
}
