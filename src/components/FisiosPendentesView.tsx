import { useCallback, useEffect, useState } from 'react';
import {
  decidirFisio,
  listarFisiosPendentes,
  type FisioPendente,
} from '../services/clinicaService';

interface FisiosPendentesViewProps {
  onMudou?: () => void;
}

function urlWhatsAppFisio(fisio: FisioPendente): string | null {
  const digitos = (fisio.telefone || '').replace(/\D/g, '');
  if (!digitos) return null;
  const numero = digitos.startsWith('55') ? digitos : `55${digitos}`;
  const primeiroNome = fisio.nome.trim().split(/\s+/)[0] || '';
  const mensagem = `Olá ${primeiroNome}, aqui é o Geovani, da Viver Melhor Fisioterapia. Recebi seu cadastro na plataforma e quero conversar sobre a aprovação.`;
  return `https://wa.me/${numero}?text=${encodeURIComponent(mensagem)}`;
}

// Fila de aprovação de fisioterapeutas. Só o dev (gestor) chega aqui:
// o App só mostra a aba na visão Dev e o banco só devolve a fila para ele.
export function FisiosPendentesView({ onMudou }: FisiosPendentesViewProps) {
  const [pendentes, setPendentes] = useState<FisioPendente[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [decidindoId, setDecidindoId] = useState<string | null>(null);

  const carregar = useCallback(async () => {
    setCarregando(true);
    try {
      setPendentes(await listarFisiosPendentes());
      setErro(null);
    } catch (err) {
      setErro(
        err instanceof Error
          ? err.message
          : 'Não foi possível carregar a fila de aprovação.',
      );
    } finally {
      setCarregando(false);
    }
  }, []);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  async function decidir(fisio: FisioPendente, decisao: 'aprovado' | 'recusado') {
    if (
      decisao === 'recusado' &&
      !window.confirm(
        `Recusar o cadastro de ${fisio.nome}? Ela não terá acesso à plataforma.`,
      )
    ) {
      return;
    }
    setDecidindoId(fisio.id);
    setErro(null);
    setAviso(null);
    try {
      const ok = await decidirFisio(fisio.id, decisao);
      if (!ok) {
        setErro(
          'A decisão não foi registrada. Confira se você está na visão Dev e tente de novo.',
        );
        return;
      }
      setAviso(
        decisao === 'aprovado'
          ? `${fisio.nome} aprovada. Ela já aparece para os pacientes e entra no próximo login.`
          : `${fisio.nome} recusada. Ela não terá acesso à plataforma.`,
      );
      await carregar();
      onMudou?.();
    } catch (err) {
      setErro(
        err instanceof Error
          ? err.message
          : 'Não foi possível registrar a decisão.',
      );
    } finally {
      setDecidindoId(null);
    }
  }

  return (
    <section>
      <div className="pac2-head">
        <div>
          <h2>Fisioterapeutas aguardando aprovação</h2>
          <p className="pac2-resumo-linha">
            Confira o CREFITO, converse pelo WhatsApp e aprove ou recuse.
          </p>
        </div>
      </div>

      {aviso && (
        <div className="alert-success" role="status">
          {aviso}
        </div>
      )}
      {erro && (
        <div className="alert-error" role="alert">
          {erro}
        </div>
      )}

      {carregando ? (
        <p className="pac2-resumo-linha">Carregando a fila…</p>
      ) : pendentes.length === 0 ? (
        <p className="pac2-resumo-linha">
          Nenhuma fisioterapeuta aguardando aprovação.
        </p>
      ) : (
        <div className="pac2-list">
          {pendentes.map((fisio) => {
            const whats = urlWhatsAppFisio(fisio);
            const decidindo = decidindoId === fisio.id;
            return (
              <article key={fisio.id} className="pac2-card">
                <div className="pac2-body">
                  <div className="pac2-name-row">
                    <strong className="pac2-name">{fisio.nome}</strong>
                  </div>
                  <p className="pac2-meta">
                    CREFITO: {fisio.crefito || 'não informado'}
                  </p>
                  <p className="pac2-meta">
                    {fisio.email || 'sem e-mail'}
                    {fisio.telefone ? ` · ${fisio.telefone}` : ''}
                  </p>
                  <div
                    style={{
                      display: 'flex',
                      gap: '8px',
                      flexWrap: 'wrap',
                      marginTop: '10px',
                    }}
                  >
                    {whats && (
                      <a
                        href={whats}
                        target="_blank"
                        rel="noreferrer"
                        className="btn"
                        style={{ textDecoration: 'none' }}
                      >
                        WhatsApp
                      </a>
                    )}
                    <button
                      type="button"
                      className="btn btn-primary"
                      style={{ width: 'auto' }}
                      disabled={decidindo}
                      onClick={() => void decidir(fisio, 'aprovado')}
                    >
                      {decidindo ? 'Aguarde…' : 'Aprovar'}
                    </button>
                    <button
                      type="button"
                      className="btn"
                      disabled={decidindo}
                      onClick={() => void decidir(fisio, 'recusado')}
                    >
                      Recusar
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
