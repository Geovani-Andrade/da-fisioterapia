import { useEffect, useState } from 'react';
import {
  aprovarSolicitacaoAgendamento,
  listarPacientes,
  listarSolicitacoesPendentes,
  recusarSolicitacaoAgendamento,
  type SolicitacaoAgendamento,
} from '../services/clinicaService';
import type { Paciente } from '../types/clinica';

const WHATSAPP_CLINICA_PADRAO = '35998549075';

function limparTelefoneParaWhatsApp(telefone: string | null): string | null {
  if (!telefone) return null;
  const apenasDigitos = telefone.replace(/\D/g, '');
  if (!apenasDigitos) return null;
  return apenasDigitos.startsWith('55')
    ? apenasDigitos
    : `55${apenasDigitos}`;
}

function formatarDataHoraBr(iso: string): string {
  return new Date(iso).toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function WhatsAppView() {
  const [pacientes, setPacientes] = useState<Paciente[]>([]);
  const [solicitacoes, setSolicitacoes] = useState<SolicitacaoAgendamento[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [processandoId, setProcessandoId] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  const [lembretePacienteAtivo, setLembretePacienteAtivo] = useState(true);
  const [avisoAgendaFisioAtivo, setAvisoAgendaFisioAtivo] = useState(true);
  const [whatsappFisio, setWhatsappFisio] = useState(WHATSAPP_CLINICA_PADRAO);
  const [pacienteWhatsId, setPacienteWhatsId] = useState('');
  const [dataHoraSessaoTexto, setDataHoraSessaoTexto] = useState(
    'amanhã às 14:00',
  );

  async function carregarDados() {
    try {
      setCarregando(true);
      const [listaPacientes, listaSolicitacoes] = await Promise.all([
        listarPacientes(),
        listarSolicitacoesPendentes(),
      ]);
      const ativos = listaPacientes.filter((p) => p.ativo);
      setPacientes(ativos);
      setSolicitacoes(listaSolicitacoes);
      if (!pacienteWhatsId && ativos.length > 0) {
        setPacienteWhatsId(ativos[0].id);
      }
    } catch (err) {
      setErro(
        err instanceof Error
          ? err.message
          : 'Erro ao carregar dados de WhatsApp.',
      );
    } finally {
      setCarregando(false);
    }
  }

  useEffect(() => {
    void carregarDados();
  }, []);

  async function handleAprovar(s: SolicitacaoAgendamento) {
    try {
      setProcessandoId(s.id);
      setErro(null);
      setAviso(null);

      const paciente = pacientes.find((p) => p.id === s.paciente_id);
      const resultado = await aprovarSolicitacaoAgendamento(
        s,
        paciente?.valor_sessao ?? 120,
        paciente?.tipo_atendimento ?? 'clinica',
      );

      setAviso(
        `Horário de ${resultado.pacienteNome} aprovado para ${formatarDataHoraBr(s.data_hora)} e atendimento criado na agenda. Outras solicitações do mesmo horário foram recusadas automaticamente.` +
          (resultado.pacienteCriado
            ? ' O paciente foi cadastrado automaticamente — confira valor da sessão e telefone na tela de Pacientes.'
            : ''),
      );
      await carregarDados();
    } catch (err) {
      setErro(
        err instanceof Error ? err.message : 'Erro ao aprovar solicitação.',
      );
    } finally {
      setProcessandoId(null);
    }
  }

  async function handleRecusar(s: SolicitacaoAgendamento) {
    try {
      setProcessandoId(s.id);
      setErro(null);
      setAviso(null);

      await recusarSolicitacaoAgendamento(s.id);
      setAviso(`Solicitação de ${s.paciente_nome} recusada.`);
      await carregarDados();
    } catch (err) {
      setErro(
        err instanceof Error ? err.message : 'Erro ao recusar solicitação.',
      );
    } finally {
      setProcessandoId(null);
    }
  }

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

      <div className="card" style={{ marginBottom: '16px' }}>
        <h3>Solicitações de Horário Pendentes ({solicitacoes.length})</h3>
        {carregando ? (
          <p>Carregando solicitações...</p>
        ) : solicitacoes.length === 0 ? (
          <p>Nenhuma solicitação pendente no momento.</p>
        ) : (
          <ul className="day-list">
            {solicitacoes.map((s) => (
              <li
                key={s.id}
                className="day-list-item"
                style={{
                  flexWrap: 'wrap',
                  gap: '8px',
                  justifyContent: 'space-between',
                }}
              >
                <div className="day-list-info">
                  <strong>{formatarDataHoraBr(s.data_hora)}</strong>
                  <span>{s.paciente_nome}</span>
                  {s.paciente_telefone && <span>({s.paciente_telefone})</span>}
                </div>
                <div className="actions-group">
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={processandoId === s.id}
                    onClick={() => void handleAprovar(s)}
                  >
                    {processandoId === s.id ? 'Salvando...' : 'Aprovar'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-danger"
                    disabled={processandoId === s.id}
                    onClick={() => void handleRecusar(s)}
                  >
                    Recusar
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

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
            <label htmlFor="whats-fisio">WhatsApp da Clínica / Fisio</label>
            <input
              id="whats-fisio"
              type="text"
              value={whatsappFisio}
              onChange={(e) => setWhatsappFisio(e.target.value)}
              placeholder="35998549075"
            />
          </div>

          <div className="field">
            <button
              type="button"
              className="btn"
              onClick={() =>
                setAviso(
                  `Regras de WhatsApp salvas para o número ${whatsappFisio || WHATSAPP_CLINICA_PADRAO}.`,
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