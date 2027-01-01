import { useEffect, useRef, useState } from 'react';

// Rascunho automático de formulário, salvo no próprio aparelho
// (localStorage). Se a pessoa sair para outro app, fechar a aba ou a
// página recarregar, o que ela digitou volta quando ela retornar.
// NUNCA guardar senha em rascunho: quem usa este utilitário só passa
// campos comuns (nome, WhatsApp, endereço...).

function lerRascunho<T>(chave: string): T | null {
  try {
    const bruto = window.localStorage.getItem(chave);
    if (!bruto) return null;
    return JSON.parse(bruto) as T;
  } catch {
    return null;
  }
}

export function apagarRascunho(chave: string): void {
  try {
    window.localStorage.removeItem(chave);
  } catch {
    // aparelho sem armazenamento disponível: segue sem rascunho
  }
}

function temConteudo(valor: unknown): boolean {
  if (valor === null || valor === undefined) return false;
  if (typeof valor === 'string') return valor.trim().length > 0;
  if (typeof valor === 'object') {
    return Object.values(valor as Record<string, unknown>).some(temConteudo);
  }
  return false;
}

export interface RascunhoFormulario {
  /** true quando um rascunho guardado foi restaurado ao abrir a tela. */
  restaurado: boolean;
  /** Apaga o rascunho do aparelho (usado após salvar com sucesso). */
  limpar: () => void;
  /** Marca o aviso como dispensado (sem uso na interface atual). */
  dispensarAviso: () => void;
}

/**
 * Liga um formulário ao rascunho automático:
 * - ao abrir, se houver rascunho guardado, chama `restaurar` com ele;
 * - a cada mudança em `valorAtual`, guarda no aparelho;
 * - `limpar()` apaga (usar após salvar com sucesso). A restauração é
 *   silenciosa: nenhum aviso é mostrado na tela.
 *
 * `valorAtual` deve ser um objeto simples com os campos do formulário
 * (sem senha). Campos vazios não geram rascunho.
 */
export function useRascunhoFormulario<T extends Record<string, unknown>>(
  chave: string,
  valorAtual: T,
  restaurar: (rascunho: T) => void,
): RascunhoFormulario {
  const [restaurado, setRestaurado] = useState(false);
  const jaRestaurou = useRef(false);
  const restaurarRef = useRef(restaurar);
  restaurarRef.current = restaurar;

  // Restaurar uma vez, ao abrir a tela.
  useEffect(() => {
    if (jaRestaurou.current) return;
    jaRestaurou.current = true;
    const guardado = lerRascunho<T>(chave);
    if (guardado && temConteudo(guardado)) {
      restaurarRef.current(guardado);
      setRestaurado(true);
    }
  }, [chave]);

  // Guardar a cada digitação (depois da restauração inicial).
  const serializado = JSON.stringify(valorAtual);
  useEffect(() => {
    if (!jaRestaurou.current) return;
    try {
      if (temConteudo(valorAtual)) {
        window.localStorage.setItem(chave, serializado);
      } else {
        window.localStorage.removeItem(chave);
      }
    } catch {
      // sem armazenamento: o formulário continua funcionando normal
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chave, serializado]);

  return {
    restaurado,
    limpar: () => {
      apagarRascunho(chave);
      setRestaurado(false);
    },
    dispensarAviso: () => setRestaurado(false),
  };
}
