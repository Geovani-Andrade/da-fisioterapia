import { useEffect, useState } from 'react';
import { listarPacientes } from '../services/clinicaService';
import type { Paciente } from '../types/clinica';

function limparTelefoneParaWhatsApp(telefone: string | null): string | null {
  if (!telefone) return null;
  const apenasDigitos = telefone.replace(/\D/g, '');
  if (!apenasDigitos) return null;
  return apenasDigitos.startsWith('55')
    ? apenasDigitos
    : `55${apenasDigitos}`;
}

export function WhatsAppView() {
  const [pacientes, setPacientes] = useState<Paciente[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  const [lembretePacienteAtivo, setLembretePacienteAtivo] = useState(true);
  const [avisoAgendaFisioAtivo, setAvisoAgendaFisioAtivo] = useState(true);
  const [whatsappFisio, setWhatsappFisio] = useState('');
  const [pacienteWhatsId, setPacienteWhatsId] = useState('');
  const [dataHoraSessaoTexto, setDataHoraSessaoTexto] = useState(
    'amanhã às 14:00',
  );

  useEffect(() => {
    async function carregar() {
      try {
        setCarregando(true);
        const lista = await listarPacientes();
        const ativos = lista.filter((p) => p.ativo);
        setPacientes(ativos);
        if (ativos.length > 0) {
          setPacienteWhatsId(ativos[0].id);
        }
      } catch (err) {
        setErro(
          err instanceof Error ? err.message : 'Erro ao carregar pacientes.',
        );
      } finally {
        setCarregando(false);
      }
    }
    carregar();
  }, []);

  function abrirWhatsAppPaciente() {
    const paciente = pacientes.find((p) => p.id === pacienteWhatsId);
    if (!paciente) {
      setErro('Selecione um paciente para enviar a mensagem.');
      return;
    }

    const numero = limparTelefoneParaWhatsApp(paciente.telefone);
    if (!numero) {
      setErro(
        `O paciente ${paciente.nome_completo} não possui telefone cadastrado.`,
      );
      return;
    }

    setErro(null);
    const mensagem = `Olá, ${paciente.nome_completo}! Passando para confirmar sua sessão de fisioterapia na DA Fisioterapia (${dataHoraSessaoTexto}). Qualquer imprevisto, nos avise por aqui.`;
    const url = `https://wa.me/${numero}?text=${encodeURIComponent(mensagem)}`;
    window.open(url, '_blank', 'noopener,noreferrer');
  }

  return (
    <section>
      <h2>WhatsApp (Pacientes e Agenda das Fisios)</h2>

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

      <div className="card">
        <h3>Automação e Avisos</h3>

        <div className="form-grid" style={{ marginBottom: '14px' }}>
          <div className="field field-checkbox">
            <label>
              <input
                type="checkbox"
                checked={lembretePacienteAtivo}
                onChange={(e) => setLembretePacienteAtivo(e.target.checked)}
              />
              Lembrete automático 24h antes para pacientes
            </label>
          </div>

          <div className="field field-checkbox">
            <label>
              <input
                type="checkbox"
                checked={avisoAgendaFisioAtivo}
                onChange={(e) => setAvisoAgendaFisioAtivo(e.target.checked)}
              />
              Resumo diário e alterações de agenda para as fisios
            </label>
          </div>

          <div className="field">
            <label htmlFor="whats-fisio">WhatsApp da Fisioterapeuta</label>
            <input
              id="whats-fisio"
              type="text"
              value={whatsappFisio}
              onChange={(e) => setWhatsappFisio(e.target.value)}
              placeholder="Ex.: (35) 99999-9999"
            />
          </div>

          <div className="field">
            <button
              type="button"
              className="btn"
              onClick={() =>
                setAviso(
                  'Regras de WhatsApp salvas (prontas para integração via Supabase Edge Function).',
                )
              }
            >
              Salvar Regras de Aviso
            </button>
          </div>
        </div>

        <hr
          style={{
            border: 0,
            borderTop: '1px solid var(--border)',
            margin: '14px 0',
          }}
        />

        <h4>Disparo Rápido de Confirmação (1 clique)</h4>
        {carregando ? (
          <p>Carregando pacientes...</p>
        ) : (
          <div className="form-grid">
            <div className="field">
              <label htmlFor="whats-paciente">Paciente</label>
              <select
                id="whats-paciente"
                value={pacienteWhatsId}
                onChange={(e) => setPacienteWhatsId(e.target.value)}
              >
                {pacientes.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.nome_completo} ({p.telefone || 'sem telefone'})
                  </option>
                ))}
              </select>
            </div>

            <div className="field">
              <label htmlFor="whats-horario">Dia / Horário da sessão</label>
              <input
                id="whats-horario"
                type="text"
                value={dataHoraSessaoTexto}
                onChange={(e) => setDataHoraSessaoTexto(e.target.value)}
                placeholder="Ex.: quinta-feira às 15:00"
              />
            </div>

            <div className="field">
              <button
                type="button"
                className="btn btn-success"
                onClick={abrirWhatsAppPaciente}
              >
                Abrir WhatsApp com Mensagem
              </button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}