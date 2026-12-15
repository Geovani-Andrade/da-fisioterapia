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

export function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [carregandoSessao, setCarregandoSessao] = useState(true);
  const [abaAtiva, setAbaAtiva] = useState<AbaAtiva>('comunidade');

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
      return;
    }
    setAbaAtiva(destino);
  }

  async function handleLogout() {
    await supabase.auth.signOut();
    setAbaAtiva('comunidade');
  }

  const estaLogado = Boolean(session);

  return (
    <div className="app-shell">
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
            disabled={abaAtiva === 'cadastro'}
          >
            Cadastro
          </button>
          <button
            type="button"
            className={`tab-btn ${abaAtiva === 'financeiro' ? 'active' : ''}`}
            onClick={() => selecionarAba('financeiro')}
            disabled={abaAtiva === 'financeiro'}
          >
            Controle / Resumo Financeiro
          </button>
          <button
            type="button"
            className={`tab-btn ${abaAtiva === 'agenda' ? 'active' : ''}`}
            onClick={() => selecionarAba('agenda')}
            disabled={abaAtiva === 'agenda'}
          >
            Agenda / Calendário
          </button>
          <button
            type="button"
            className={`tab-btn ${abaAtiva === 'tributario' ? 'active' : ''}`}
            onClick={() => selecionarAba('tributario')}
            disabled={abaAtiva === 'tributario'}
          >
            Simulador PF x PJ
          </button>
          <button
            type="button"
            className={`tab-btn ${abaAtiva === 'comunidade' ? 'active' : ''}`}
            onClick={() => selecionarAba('comunidade')}
            disabled={abaAtiva === 'comunidade'}
          >
            Newsletter, Eventos e Cursos
          </button>
          <button
            type="button"
            className={`tab-btn ${abaAtiva === 'whatsapp' ? 'active' : ''}`}
            onClick={() => selecionarAba('whatsapp')}
            disabled={abaAtiva === 'whatsapp'}
          >
            WhatsApp
          </button>
          <button
            type="button"
            className={`tab-btn ${abaAtiva === 'notas_fiscais' ? 'active' : ''}`}
            onClick={() => selecionarAba('notas_fiscais')}
            disabled={abaAtiva === 'notas_fiscais'}
          >
            Notas Fiscais
          </button>
        </nav>

        <div style={{ marginTop: 'auto', paddingTop: '16px' }}>
          {estaLogado ? (
            <button type="button" className="btn" onClick={handleLogout}>
              Sair ({session?.user.email})
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => setAbaAtiva('login')}
            >
              Entrar na Clínica
            </button>
          )}
        </div>
      </aside>

      <main className="main-content">
        {carregandoSessao ? (
          <p>Verificando sessão...</p>
        ) : (
          <>
            {abaAtiva === 'login' && !estaLogado && (
              <LoginView
                onAcessarPublico={() => setAbaAtiva('comunidade')}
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
    </div>
  );
}

export default App;