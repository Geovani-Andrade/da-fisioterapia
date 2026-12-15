import { useState } from 'react';
import { AgendaView } from './components/AgendaView';
import { ComunidadeCursosView } from './components/ComunidadeCursosView';
import { NotasFiscaisView } from './components/NotasFiscaisView';
import { PacientesView } from './components/PacientesView';
import { SimuladorTributarioView } from './components/SimuladorTributarioView';
import { WhatsAppView } from './components/WhatsAppView';

type AbaAtiva =
  | 'cadastro'
  | 'financeiro'
  | 'agenda'
  | 'tributario'
  | 'comunidade'
  | 'whatsapp'
  | 'notas_fiscais';

export function App() {
  const [abaAtiva, setAbaAtiva] = useState<AbaAtiva>('cadastro');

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
            onClick={() => setAbaAtiva('cadastro')}
            disabled={abaAtiva === 'cadastro'}
          >
            Cadastro
          </button>
          <button
            type="button"
            className={`tab-btn ${abaAtiva === 'financeiro' ? 'active' : ''}`}
            onClick={() => setAbaAtiva('financeiro')}
            disabled={abaAtiva === 'financeiro'}
          >
            Controle / Resumo Financeiro
          </button>
          <button
            type="button"
            className={`tab-btn ${abaAtiva === 'agenda' ? 'active' : ''}`}
            onClick={() => setAbaAtiva('agenda')}
            disabled={abaAtiva === 'agenda'}
          >
            Agenda / Calendário
          </button>
          <button
            type="button"
            className={`tab-btn ${abaAtiva === 'tributario' ? 'active' : ''}`}
            onClick={() => setAbaAtiva('tributario')}
            disabled={abaAtiva === 'tributario'}
          >
            Simulador PF x PJ
          </button>
          <button
            type="button"
            className={`tab-btn ${abaAtiva === 'comunidade' ? 'active' : ''}`}
            onClick={() => setAbaAtiva('comunidade')}
            disabled={abaAtiva === 'comunidade'}
          >
            Newsletter, Eventos e Cursos
          </button>
          <button
            type="button"
            className={`tab-btn ${abaAtiva === 'whatsapp' ? 'active' : ''}`}
            onClick={() => setAbaAtiva('whatsapp')}
            disabled={abaAtiva === 'whatsapp'}
          >
            WhatsApp
          </button>
          <button
            type="button"
            className={`tab-btn ${abaAtiva === 'notas_fiscais' ? 'active' : ''}`}
            onClick={() => setAbaAtiva('notas_fiscais')}
            disabled={abaAtiva === 'notas_fiscais'}
          >
            Notas Fiscais
          </button>
        </nav>
      </aside>

      <main className="main-content">
        {abaAtiva === 'cadastro' && <PacientesView modo="cadastro" />}
        {abaAtiva === 'financeiro' && <PacientesView modo="financeiro" />}
        {abaAtiva === 'agenda' && <AgendaView />}
        {abaAtiva === 'tributario' && <SimuladorTributarioView />}
        {abaAtiva === 'comunidade' && <ComunidadeCursosView />}
        {abaAtiva === 'whatsapp' && <WhatsAppView />}
        {abaAtiva === 'notas_fiscais' && <NotasFiscaisView />}
      </main>
    </div>
  );
}

export default App;