import { useEffect, useState } from 'react';
import {
  aprovarSolicitacaoAgendamento,
  decidirPedidoTroca,
  listarPacientes,
  listarPedidosTrocaPendentes,
  listarSolicitacoesPendentes,
  recusarSolicitacaoAgendamento,
  type PedidoTrocaFisioterapeuta,
  type SolicitacaoAgendamento,
} from '../services/clinicaService';
import type { Paciente } from '../types/clinica';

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
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function WhatsAppView() {
  const [pacientes, setPacientes] = useState<Paciente[]>([]);
  const [solicitacoes, setSolicitacoes] = useState<SolicitacaoAgendamento[]>([]);
  const [pedidosTroca, setPedidosTroca] = useState<PedidoTrocaFisioterapeuta[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [processandoId, setProcessandoId] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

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
      // Fila de troca é um extra: se a tabela ainda não existir no
      // banco, a tela de solicitações continua funcionando.
      try {
        setPedidosTroca(await listarPedidosTrocaPendentes());
      } catch {
        setPedidosTroca([]);
      }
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

  async function handleDecidirTroca(
    pedido: PedidoTrocaFisioterapeuta,
    decisao: 'aprovado' | 'recusado',
  ) {
    try {
      setProcessandoId(pedido.id);
      setErro(null);
      setAviso(null);
      await decidirPedidoTroca(pedido.id, decisao);
      setAviso(
        decisao === 'aprovado'
          ? `Troca aprovada: ${pedido.paciente_nome} agora é paciente de ${pedido.fisioterapeuta_desejada_nome}. O histórico continua o mesmo. Avise o paciente pelo WhatsApp.`
          : `Pedido de troca de ${pedido.paciente_nome} recusado. A fisioterapeuta atual continua a mesma. Avise o paciente pelo WhatsApp.`,
      );
      await carregarDados();
    } catch (err) {
      setErro(
        err instanceof Error ? err.message : 'Erro ao decidir o pedido.',
      );
    } finally {
      setProcessandoId(null);
    }
  }

  const pacienteSelecionado = pacientes.find((p) => p.id === pacienteWhatsId);
  const mensagemConfirmacao = pacienteSelecionado
    ? `Olá, ${pacienteSelecionado.nome_completo}! Passando para confirmar sua sessão de fisioterapia na Viver Melhor Fisioterapia (${dataHoraSessaoTexto}). Qualquer imprevisto, nos avise por aqui.`
    : '';

  function abrirWhatsAppPaciente() {
    const paciente = pacienteSelecionado;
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
    const url = `https://wa.me/${numero}?text=${encodeURIComponent(mensagemConfirmacao)}`;
    window.open(url, '_blank', 'noopener,noreferrer');
  }

  return (
    <section className="wpp2">
      <h2 className="wpp2-titulo">WhatsApp</h2>
      <p className="wpp2-subtitulo">
        Solicitações de horário e confirmações com pacientes.
      </p>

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

      <h3 className="wpp2-secao">
        Solicitações pendentes
        {solicitacoes.length > 0 && ` (${solicitacoes.length})`}
      </h3>
      {carregando ? (
        <p className="wpp2-linha-vazia">Carregando solicitações...</p>
      ) : solicitacoes.length === 0 ? (
        <p className="wpp2-linha-vazia">Nenhuma solicitação pendente.</p>
      ) : (
        <div className="wpp2-lista">
          {solicitacoes.map((s) => (
            <div key={s.id} className="card wpp2-card">
              <div className="wpp2-card-info">
                <strong>{formatarDataHoraBr(s.data_hora)}</strong>
                <span>
                  {s.paciente_nome}
                  {s.paciente_telefone && ` · ${s.paciente_telefone}`}
                </span>
              </div>
              <div className="actions-group wpp2-acoes">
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
            </div>
          ))}
        </div>
      )}

      <h3 className="wpp2-secao">
        Pedidos de troca de fisioterapeuta
        {pedidosTroca.length > 0 && ` (${pedidosTroca.length})`}
      </h3>
      {carregando ? (
        <p className="wpp2-linha-vazia">Carregando pedidos...</p>
      ) : pedidosTroca.length === 0 ? (
        <p className="wpp2-linha-vazia">Nenhum pedido de troca pendente.</p>
      ) : (
        <div className="wpp2-lista">
          {pedidosTroca.map((pedido) => (
            <div key={pedido.id} className="card wpp2-card">
              <div className="wpp2-card-info">
                <strong>{pedido.paciente_nome}</strong>
                <span>
                  {pedido.fisioterapeuta_atual_nome
                    ? `De ${pedido.fisioterapeuta_atual_nome} para ${pedido.fisioterapeuta_desejada_nome}`
                    : `Quer ser paciente de ${pedido.fisioterapeuta_desejada_nome}`}
                  {pedido.paciente_telefone &&
                    ` · ${pedido.paciente_telefone}`}
                </span>
                {pedido.motivo && <span>Motivo: {pedido.motivo}</span>}
                <span>
                  Pedido em{' '}
                  {new Date(pedido.criado_em).toLocaleDateString('pt-BR')}
                </span>
              </div>
              <div className="actions-group wpp2-acoes">
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={processandoId === pedido.id}
                  onClick={() => void handleDecidirTroca(pedido, 'aprovado')}
                >
                  {processandoId === pedido.id ? 'Salvando...' : 'Aprovar troca'}
                </button>
                <button
                  type="button"
                  className="btn btn-danger"
                  disabled={processandoId === pedido.id}
                  onClick={() => void handleDecidirTroca(pedido, 'recusado')}
                >
                  Recusar
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <h3 className="wpp2-secao">Confirmar sessão com paciente</h3>
      {carregando ? (
        <p className="wpp2-linha-vazia">Carregando pacientes...</p>
      ) : pacientes.length === 0 ? (
        <p className="wpp2-linha-vazia">Nenhum paciente ativo cadastrado.</p>
      ) : (
        <div className="card wpp2-card wpp2-confirmar">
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
              <label htmlFor="whats-horario">Quando</label>
              <input
                id="whats-horario"
                type="text"
                value={dataHoraSessaoTexto}
                onChange={(e) => setDataHoraSessaoTexto(e.target.value)}
                placeholder="Ex.: quinta-feira às 15:00"
              />
            </div>
          </div>

          {mensagemConfirmacao && (
            <p className="wpp2-previa">“{mensagemConfirmacao}”</p>
          )}

          <button
            type="button"
            className="btn btn-success wpp2-abrir"
            onClick={abrirWhatsAppPaciente}
          >
            Abrir WhatsApp com a mensagem
          </button>
        </div>
      )}

      <p className="wpp2-em-breve">
        Lembretes automáticos pelo WhatsApp: em breve, após o domínio próprio
        da clínica.
      </p>
    </section>
  );
}
