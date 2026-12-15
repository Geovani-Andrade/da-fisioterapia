import { useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { AgendaView } from './components/AgendaView';
import { ComunidadeCursosView } from './components/ComunidadeCursosView';
import { LoginView } from './components/LoginView';
import { NotasFiscaisView } from './components/NotasFiscaisView';
import { PacientesView } from './components/PacientesView';
import { SimuladorTributarioView } from './components/SimuladorTributarioView';
import { WhatsAppView } from './components/WhatsAppView';
import { supabase } from './services/supabase';

type AbaAtiva =
  | 'cadastro'
  | 'financeiro'
  | 'agenda'
  | 'tributario'
  | 'comunidade'
  | 'whatsapp'
  | 'notas_fiscais'
  | 'login';

const ABAS_INTERNAS: AbaAtiva[] = [
  'cadastro',
  'financeiro',
  'agenda',
  'tributario',
  'whatsapp',
  'notas_fiscais',
];

const BREAKPOINT_MOBILE = 820;

function verificarTelaMobile(): boolean {
  if (typeof window === 'undefined') return false;
  return window.innerWidth <= BREAKPOINT_MOBILE;
}

export function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [carregandoSessao, setCarregandoSessao] = useState(true);
  const [isMobile, setIsMobile] = useState<boolean>(() => verificarTelaMobile());
  const [exibindoMenuMobile, setExibindoMenuMobile] = useState<boolean>(() =>
    verificarTelaMobile(),
  );
  const [abaAtiva, setAbaAtiva] = useState<AbaAtiva>('comunidade');

  useEffect(() => {
    function handleResize() {
      const mobileAtual = verificarTelaMobile();
      setIsMobile((anterior) => {
        if (mobileAtual && !anterior) {
          setExibindoMenuMobile(true);
        }
        if (!mobileAtual && anterior) {
          setExibindoMenuMobile(false);
        }
        return mobileAtual;
      });
    }

    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  useEffect(() => {
    let ativo = true;

    async function carregarSessaoInicial() {
      const { data } = await supabase.auth.getSession();
      if (!ativo) return;

      const sessaoAtual = data.session ?? null;
      setSession(sessaoAtual);
      if (sessaoAtual) {
        setAbaAtiva('cadastro');
      }
      setCarregandoSessao(false);
    }

    void carregarSessaoInicial();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, novaSessao) => {
      if (!ativo) return;
      setSession(novaSessao);
      if (novaSessao) {
        setAbaAtiva((atual) => (atual === 'login' ? 'cadastro' : atual));
        if (verificarTelaMobile()) {
          setExibindoMenuMobile(false);
        }
      } else {
        setAbaAtiva((atual) =>
          ABAS_INTERNAS.includes(atual) ? 'login' : atual,
        );
      }
    });

    return () => {
      ativo = false;
      subscription.unsubscribe();
    };
  }, []);

  function selecionarAba(destino: AbaAtiva) {
    if (!session && ABAS_INTERNAS.includes(destino)) {
      setAbaAtiva('login');
      if (isMobile) {
        setExibindoMenuMobile(false);
      }
      return;
    }

    setAbaAtiva(destino);
    if (isMobile) {
      setExibindoMenuMobile(false);
    }
  }

  function abrirTelaLoginMobile() {
    setAbaAtiva('login');
    if (isMobile) {
      setExibindoMenuMobile(false);
    }
  }

  async function handleLogout() {
    await supabase.auth.signOut();
    setAbaAtiva('comunidade');
    if (isMobile) {
      setExibindoMenuMobile(true);
    }
  }

  const estaLogado = Boolean(session);
  const mostrarMenu = !isMobile || exibindoMenuMobile;
  const mostrarConteudo = !isMobile || !exibindoMenuMobile;

  return (
    <div className="app-shell">
      {mostrarMenu && (
        <aside className="sidebar">
          <div className="sidebar-header">
            <h1>DA Fisioterapia</h1>
            <p className="sidebar-subtitle">Gestão Clínica &amp; Ecossistema</p>
          </div>

          <nav className="tabs-nav" aria-label="Navegação principal">
            <button
              type="button"
              className={`tab-btn ${abaAtiva === 'cadastro' ? 'active' : ''}`}
              onClick={() => selecionarAba('cadastro')}
              disabled={!isMobile && abaAtiva === 'cadastro'}
            >
              Cadastro
            </button>
            <button
              type="button"
              className={`tab-btn ${abaAtiva === 'financeiro' ? 'active' : ''}`}
              onClick={() => selecionarAba('financeiro')}
              disabled={!isMobile && abaAtiva === 'financeiro'}
            >
              Controle / Resumo Financeiro
            </button>
            <button
              type="button"
              className={`tab-btn ${abaAtiva === 'agenda' ? 'active' : ''}`}
              onClick={() => selecionarAba('agenda')}
              disabled={!isMobile && abaAtiva === 'agenda'}
            >
              Agenda / Calendário
            </button>
            <button
              type="button"
              className={`tab-btn ${abaAtiva === 'tributario' ? 'active' : ''}`}
              onClick={() => selecionarAba('tributario')}
              disabled={!isMobile && abaAtiva === 'tributario'}
            >
              Simulador PF x PJ
            </button>
            <button
              type="button"
              className={`tab-btn ${abaAtiva === 'comunidade' ? 'active' : ''}`}
              onClick={() => selecionarAba('comunidade')}
              disabled={!isMobile && abaAtiva === 'comunidade'}
            >
              Newsletter, Eventos e Cursos
            </button>
            <button
              type="button"
              className={`tab-btn ${abaAtiva === 'whatsapp' ? 'active' : ''}`}
              onClick={() => selecionarAba('whatsapp')}
              disabled={!isMobile && abaAtiva === 'whatsapp'}
            >
              WhatsApp
            </button>
            <button
              type="button"
              className={`tab-btn ${abaAtiva === 'notas_fiscais' ? 'active' : ''}`}
              onClick={() => selecionarAba('notas_fiscais')}
              disabled={!isMobile && abaAtiva === 'notas_fiscais'}
            >
              Notas Fiscais
            </button>
          </nav>

          <div className="sidebar-auth-actions">
            {estaLogado ? (
              <button type="button" className="btn" onClick={handleLogout}>
                Sair ({session?.user.email})
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-primary"
                onClick={abrirTelaLoginMobile}
              >
                Entrar na Clínica
              </button>
            )}
          </div>
        </aside>
      )}

      {mostrarConteudo && (
        <main className="main-content">
          {isMobile && (
            <div className="mobile-back-bar">
              <button
                type="button"
                className="btn"
                onClick={() => setExibindoMenuMobile(true)}
              >
                ← Voltar ao menu
              </button>
            </div>
          )}

          {carregandoSessao ? (
            <p>Verificando sessão...</p>
          ) : (
            <>
              {abaAtiva === 'login' && !estaLogado && (
                <LoginView
                  onAcessarPublico={() => {
                    setAbaAtiva('comunidade');
                    if (isMobile) {
                      setExibindoMenuMobile(false);
                    }
                  }}
                />
              )}
              {abaAtiva === 'cadastro' && estaLogado && (
                <PacientesView modo="cadastro" />
              )}
              {abaAtiva === 'financeiro' && estaLogado && (
                <PacientesView modo="financeiro" />
              )}
              {abaAtiva === 'agenda' && estaLogado && <AgendaView />}
              {abaAtiva === 'tributario' && estaLogado && (
                <SimuladorTributarioView />
              )}
              {abaAtiva === 'comunidade' && <ComunidadeCursosView />}
              {abaAtiva === 'whatsapp' && estaLogado && <WhatsAppView />}
              {abaAtiva === 'notas_fiscais' && estaLogado && (
                <NotasFiscaisView />
              )}
            </>
          )}
        </main>
      )}
    </div>
  );
}

export default App;