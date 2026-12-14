import { useState } from 'react';
import { AgendaView } from './components/AgendaView';
import { PacientesView } from './components/PacientesView';

type AbaAtiva = 'cadastro' | 'financeiro' | 'agenda';

export function App() {
  const [abaAtiva, setAbaAtiva] = useState<AbaAtiva>('financeiro');

  return (
    <main>
      <h1>DA Fisioterapia</h1>

      <nav aria-label="Navegação principal">
        <button
          type="button"
          onClick={() => setAbaAtiva('cadastro')}
          disabled={abaAtiva === 'cadastro'}
        >
          Cadastro
        </button>{' '}
        <button
          type="button"
          onClick={() => setAbaAtiva('financeiro')}
          disabled={abaAtiva === 'financeiro'}
        >
          Controle / Resumo Financeiro
        </button>{' '}
        <button
          type="button"
          onClick={() => setAbaAtiva('agenda')}
          disabled={abaAtiva === 'agenda'}
        >
          Agenda / Calendário
        </button>
      </nav>

      <div style={{ marginTop: '1rem' }}>
        {abaAtiva === 'cadastro' && <PacientesView modo="cadastro" />}
        {abaAtiva === 'financeiro' && <PacientesView modo="financeiro" />}
        {abaAtiva === 'agenda' && <AgendaView />}
      </div>
    </main>
  );
}

export default App;