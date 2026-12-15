import { useState } from 'react';
import { AgendaView } from './components/AgendaView';
import { PacientesView } from './components/PacientesView';

type AbaAtiva = 'cadastro' | 'financeiro' | 'agenda';

export function App() {
  const [abaAtiva, setAbaAtiva] = useState<AbaAtiva>('financeiro');

  return (
    <main>
      <h1>DA Fisioterapia</h1>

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
      </nav>

      <div style={{ marginTop: '16px' }}>
        {abaAtiva === 'cadastro' && <PacientesView modo="cadastro" />}
        {abaAtiva === 'financeiro' && <PacientesView modo="financeiro" />}
        {abaAtiva === 'agenda' && <AgendaView />}
      </div>
    </main>
  );
}

export default App;