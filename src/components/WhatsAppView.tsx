import { useEffect, useState } from 'react';
import {
  aprovarSolicitacaoAgendamento,
  atualizarStatusListaEspera,
  decidirPedidoTroca,
  formatarWhatsAppBr,
  listarListaEspera,
  listarPacientes,
  listarPedidosRemarcarCancelar,
  listarPedidosTrocaPendentes,
  resolverPedidoRemarcarCancelar,
  listarSolicitacoesPendentes,
  recusarSolicitacaoAgendamento,
  type ItemListaEspera,
  type PedidoRemarcarCancelar,
  type PedidoTrocaFisioterapeuta,
  type StatusListaEspera,
  type SolicitacaoAgendamento,
} from '../services/clinicaService';
import { SeletorLocal, rotuloLocal } from './SeletorLocal';
import type { TipoAtendimento } from '../types/clinica';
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

function formatarMoeda(valor: number): string {
  return valor.toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  });
}

function normalizarNomeComparacao(nome: string): string {
  return nome
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

/** Mesmo bloco de 1 hora usado na aprovação (hora cheia). */
function mesmoHorario(aIso: string, bIso: string): boolean {
  const a = new Date(aIso);
  a.setMinutes(0, 0, 0);
  const b = new Date(bIso);
  b.setMinutes(0, 0, 0);
  return a.getTime() === b.getTime();
}

/** Aceita "120", "120,00" e "1.200,00". Retorna null se não for valor válido. */
function lerValorSessao(texto: string): number | null {
  const limpo = texto.trim().replace(/^R\$\s*/i, '').replace(/\s/g, '');
  if (!limpo) return null;
  const normalizado = limpo.includes(',')
    ? limpo.replace(/\./g, '').replace(',', '.')
    : limpo;
  const valor = Number(normalizado);
  return Number.isFinite(valor) && valor > 0 ? valor : null;
}

export function WhatsAppView() {
  const [pacientes, setPacientes] = useState<Paciente[]>([]);
  const [solicitacoes, setSolicitacoes] = useState<SolicitacaoAgendamento[]>([]);
  const [pedidosTroca, setPedidosTroca] = useState<PedidoTrocaFisioterapeuta[]>([]);
  const [listaEspera, setListaEspera] = useState<ItemListaEspera[]>([]);
  const [pedidosLembrete, setPedidosLembrete] = useState<PedidoRemarcarCancelar[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [processandoId, setProcessandoId] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  // Confirmação de aprovação aberta no próprio cartão (mobile primeiro):
  // nada é aprovado só com o toque em "Aprovar".
  const [confirmandoId, setConfirmandoId] = useState<string | null>(null);
  const [valorSessaoTexto, setValorSessaoTexto] = useState('');
  const [localAprovacao, setLocalAprovacao] =
    useState<TipoAtendimento>('clinica');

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
      try {
        setListaEspera(await listarListaEspera());
      } catch {
        setListaEspera([]);
      }
      // Fila do lembrete: extra, igual às outras filas desta tela.
      try {
        setPedidosLembrete(await listarPedidosRemarcarCancelar());
      } catch {
        setPedidosLembrete([]);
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

  /**
   * Paciente já cadastrado desta solicitação, quando dá para saber:
   * pelo vínculo ou por um único cadastro ativo com o mesmo nome.
   */
  function pacienteCadastrado(s: SolicitacaoAgendamento): Paciente | undefined {
    if (s.paciente_id) {
      return pacientes.find((p) => p.id === s.paciente_id);
    }
    const nomeAlvo = normalizarNomeComparacao(s.paciente_nome);
    const encontrados = pacientes.filter(
      (p) => normalizarNomeComparacao(p.nome_completo) === nomeAlvo,
    );
    return encontrados.length === 1 ? encontrados[0] : undefined;
  }

  /**
   * Só pede o valor quando não há cadastro com valor para usar.
   * Com paciente vinculado, o valor do cadastro é usado (conferido no
   * serviço), mesmo que ele não esteja na lista de ativos desta tela.
   */
  function precisaInformarValor(s: SolicitacaoAgendamento): boolean {
    return !s.paciente_id && !pacienteCadastrado(s);
  }

  function abrirConfirmacao(s: SolicitacaoAgendamento) {
    setErro(null);
    setAviso(null);
    setValorSessaoTexto('');
    setLocalAprovacao(
      s.tipo_atendimento === 'domiciliar' || s.tipo_atendimento === 'clinica'
        ? s.tipo_atendimento
        : (pacienteCadastrado(s)?.tipo_atendimento ?? 'clinica'),
    );
    setConfirmandoId(s.id);
  }

  function fecharConfirmacao() {
    setConfirmandoId(null);
    setValorSessaoTexto('');
  }

  async function handleAprovar(s: SolicitacaoAgendamento) {
    const precisaValor = precisaInformarValor(s);
    const valorInformado = precisaValor
      ? lerValorSessao(valorSessaoTexto)
      : null;

    if (precisaValor && valorInformado === null) {
      setErro(
        'Informe o valor da sessão para aprovar. Sem valor definido, o paciente não é cadastrado com valor padrão.',
      );
      return;
    }

    try {
      setProcessandoId(s.id);
      setErro(null);
      setAviso(null);

      const resultado = await aprovarSolicitacaoAgendamento(
        s,
        valorInformado,
        localAprovacao,
      );

      const recusadas =
        resultado.quantidadeRecusadas > 0
          ? ` ${resultado.quantidadeRecusadas} outra(s) solicitação(ões) do mesmo horário foi(ram) recusada(s).`
          : ' Nenhuma outra solicitação do mesmo horário foi recusada.';

      setAviso(
        `Horário de ${resultado.pacienteNome} aprovado para ${formatarDataHoraBr(s.data_hora)}. Atendimento criado na agenda com valor de ${formatarMoeda(resultado.valorSessao)}.` +
          recusadas +
          (resultado.pacienteCriado
            ? ' O paciente foi cadastrado com o valor informado — confira o telefone na tela de Pacientes.'
            : ''),
      );
      fecharConfirmacao();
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
      if (confirmandoId === s.id) fecharConfirmacao();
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

  async function handleStatusEspera(item: ItemListaEspera, status: StatusListaEspera) {
    try {
      setProcessandoId(item.id);
      setErro(null);
      await atualizarStatusListaEspera(item.id, status);
      setAviso(
        status === 'chamado'
          ? `${item.nome} marcado como chamado.`
          : status === 'agendado'
            ? `${item.nome} marcado como agendado e saiu da fila.`
            : `${item.nome} descartado da lista de espera.`,
      );
      await carregarDados();
    } catch (err) {
      setErro(err instanceof Error ? err.message : 'Erro ao atualizar a lista de espera.');
    } finally {
      setProcessandoId(null);
    }
  }

  const rotuloHorario: Record<string, string> = {
    manha: 'Manhã', tarde: 'Tarde', noite: 'Noite', qualquer: 'Qualquer horário',
  };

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

  async function handleResolverPedidoLembrete(pedido: PedidoRemarcarCancelar) {
    try {
      setProcessandoId(pedido.id);
      setErro(null);
      setAviso(null);
      await resolverPedidoRemarcarCancelar(pedido.id);
      setPedidosLembrete((atuais) => atuais.filter((p) => p.id !== pedido.id));
      setAviso(`Pedido de ${pedido.paciente_nome} marcado como resolvido.`);
    } catch (err) {
      setErro(err instanceof Error ? err.message : 'Erro ao resolver pedido.');
    } finally {
      setProcessandoId(null);
    }
  }

  function chamarPacientePedido(pedido: PedidoRemarcarCancelar) {
    const numero = limparTelefoneParaWhatsApp(pedido.paciente_telefone);
    if (!numero) {
      setErro(`O paciente ${pedido.paciente_nome} não possui telefone cadastrado.`);
      return;
    }
    const primeiroNome = pedido.paciente_nome.trim().split(/\s+/)[0];
    const texto =
      pedido.confirmacao_status === 'remarcar_solicitado'
        ? `Olá, ${primeiroNome}! Recebemos seu pedido para remarcar a sessão de ${formatarDataHoraBr(pedido.data_hora)}. Qual horário funciona melhor para você?`
        : `Olá, ${primeiroNome}! Recebemos seu pedido de cancelamento da sessão de ${formatarDataHoraBr(pedido.data_hora)}. Podemos confirmar o cancelamento ou prefere remarcar?`;
    window.open(
      `https://wa.me/${numero}?text=${encodeURIComponent(texto)}`,
      '_blank',
      'noopener,noreferrer',
    );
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
        Pedidos do lembrete: remarcar / cancelar
        {pedidosLembrete.length > 0 && ` (${pedidosLembrete.length})`}
      </h3>
      {carregando ? (
        <p className="wpp2-linha-vazia">Carregando pedidos...</p>
      ) : pedidosLembrete.length === 0 ? (
        <p className="wpp2-linha-vazia">
          Nenhum pedido de remarcar ou cancelar aguardando.
        </p>
      ) : (
        <div className="wpp2-lista">
          {pedidosLembrete.map((pedido) => (
            <div key={pedido.id} className="card wpp2-card">
              <div className="wpp2-card-info">
                <strong>
                  {pedido.confirmacao_status === 'remarcar_solicitado'
                    ? 'Quer remarcar'
                    : 'Quer cancelar'}{' '}
                  · {formatarDataHoraBr(pedido.data_hora)}
                </strong>
                <span>
                  {pedido.paciente_nome}
                  {pedido.paciente_telefone && ` · ${pedido.paciente_telefone}`}
                </span>
                <span>
                  A sessão continua na agenda até a equipe resolver.
                </span>
              </div>
              <div className="actions-group wpp2-acoes">
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={processandoId === pedido.id}
                  onClick={() => chamarPacientePedido(pedido)}
                >
                  Chamar no WhatsApp
                </button>
                <button
                  type="button"
                  className="btn"
                  disabled={processandoId === pedido.id}
                  onClick={() => void handleResolverPedidoLembrete(pedido)}
                >
                  Marcar resolvido
                </button>
              </div>
            </div>
          ))}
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
          {solicitacoes.map((s) => {
            const concorrentes = solicitacoes.filter(
              (outra) =>
                outra.id !== s.id && mesmoHorario(outra.data_hora, s.data_hora),
            );
            const paciente = pacienteCadastrado(s);
            const precisaValor = precisaInformarValor(s);
            const confirmando = confirmandoId === s.id;
            const processando = processandoId === s.id;

            return (
              <div key={s.id} className="card wpp2-card">
                <div className="wpp2-card-info">
                  <strong>{formatarDataHoraBr(s.data_hora)}</strong>
                  <span>
                    {s.paciente_nome}
                    {s.paciente_telefone && ` · ${s.paciente_telefone}`}{' '}
                    <span
                      className={`badge ${s.tipo_atendimento === 'domiciliar' ? 'badge-local-domicilio' : 'badge-local-clinica'}`}
                    >
                      {rotuloLocal(s.tipo_atendimento)}
                    </span>
                  </span>
                </div>

                {!confirmando && (
                  <div className="actions-group wpp2-acoes">
                    <button
                      type="button"
                      className="btn btn-primary"
                      disabled={processando}
                      onClick={() => abrirConfirmacao(s)}
                    >
                      Aprovar
                    </button>
                    <button
                      type="button"
                      className="btn btn-danger"
                      disabled={processando}
                      onClick={() => void handleRecusar(s)}
                    >
                      Recusar
                    </button>
                  </div>
                )}

                {confirmando && (
                  <div style={{ flexBasis: '100%', width: '100%' }}>
                    <p style={{ margin: '4px 0 8px' }}>
                      <strong>Confirmar aprovação?</strong> Ao aprovar{' '}
                      {s.paciente_nome} para {formatarDataHoraBr(s.data_hora)},
                      o atendimento entra na agenda.
                    </p>

                    <SeletorLocal
                      idBase={`aprovacao-local-${s.id}`}
                      valor={localAprovacao}
                      onChange={setLocalAprovacao}
                    />

                    {concorrentes.length > 0 ? (
                      <p style={{ margin: '0 0 8px' }}>
                        <strong>Atenção:</strong> {concorrentes.length} outra(s)
                        solicitação(ões) do mesmo horário será(ão) recusada(s):{' '}
                        {concorrentes.map((c) => c.paciente_nome).join(', ')}.
                      </p>
                    ) : (
                      <p style={{ margin: '0 0 8px' }}>
                        Nenhuma outra solicitação do mesmo horário será
                        recusada.
                      </p>
                    )}

                    {precisaValor ? (
                      <div className="field" style={{ marginBottom: '12px' }}>
                        <label htmlFor={`valor-sessao-${s.id}`}>
                          Valor da sessão (R$)
                        </label>
                        <input
                          id={`valor-sessao-${s.id}`}
                          type="text"
                          inputMode="decimal"
                          autoFocus
                          value={valorSessaoTexto}
                          onChange={(e) => setValorSessaoTexto(e.target.value)}
                          placeholder="Ex.: 120,00"
                        />
                        <small>
                          Este paciente ainda não tem um cadastro único com
                          valor definido. Informe o valor: se ele for
                          cadastrado agora, é esse valor que fica salvo. Não
                          usamos valor padrão.
                        </small>
                      </div>
                    ) : (
                      <p style={{ margin: '0 0 12px' }}>
                        Valor da sessão do cadastro:{' '}
                        <strong>
                          {paciente
                            ? formatarMoeda(paciente.valor_sessao)
                            : 'será usado o valor já salvo no cadastro do paciente'}
                        </strong>
                        .
                      </p>
                    )}

                    <div className="actions-group">
                      <button
                        type="button"
                        className="btn btn-primary"
                        disabled={processando}
                        onClick={() => void handleAprovar(s)}
                      >
                        {processando ? 'Salvando...' : 'Confirmar aprovação'}
                      </button>
                      <button
                        type="button"
                        className="btn"
                        disabled={processando}
                        onClick={fecharConfirmacao}
                      >
                        Voltar
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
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


      <h3 className="wpp2-secao">
        Lista de espera (sem cadastro)
        {listaEspera.length > 0 && ` (${listaEspera.length})`}
      </h3>
      {carregando ? (
        <p className="wpp2-linha-vazia">Carregando lista de espera...</p>
      ) : listaEspera.length === 0 ? (
        <p className="wpp2-linha-vazia">Ninguém na lista de espera.</p>
      ) : (
        <div className="wpp2-lista">
          {listaEspera.map((item) => (
            <div key={item.id} className="card wpp2-card">
              <div className="wpp2-card-info">
                <strong>{item.nome}</strong>
                <span>
                  {formatarWhatsAppBr(item.whatsapp)} · {rotuloHorario[item.preferencia_horario]}
                  {item.cidade_bairro && ` · ${item.cidade_bairro}`}
                  {item.status === 'chamado' && ' · já chamado'}
                </span>
                {item.procura && <span>Procura: {item.procura}</span>}
                <span>Entrou em {new Date(item.criado_em).toLocaleDateString('pt-BR')}</span>
              </div>
              <div className="actions-group wpp2-acoes">
                <a
                  className="btn btn-success"
                  href={`https://wa.me/55${item.whatsapp}?text=${encodeURIComponent(`Olá, ${item.nome}! Aqui é da Viver Melhor Fisioterapia. Você entrou na nossa lista de espera e abriu um horário. Quer agendar sua avaliação?`)}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  Chamar no WhatsApp
                </a>
                {item.status === 'novo' && (
                  <button type="button" className="btn" disabled={processandoId === item.id} onClick={() => void handleStatusEspera(item, 'chamado')}>
                    Marcar chamado
                  </button>
                )}
                <button type="button" className="btn btn-primary" disabled={processandoId === item.id} onClick={() => void handleStatusEspera(item, 'agendado')}>
                  Agendou
                </button>
                <button type="button" className="btn btn-danger" disabled={processandoId === item.id} onClick={() => void handleStatusEspera(item, 'descartado')}>
                  Descartar
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <h3 className="wpp2-secao">Confirmar sessão com paciente (manual)</h3>
      <p className="wpp2-subtitulo">
        Esta confirmação é manual: você abre o WhatsApp e envia a mensagem.
        Quando o lembrete automático estiver ativo, não envie esta mensagem
        para a mesma sessão, para o paciente não receber a confirmação duas
        vezes.
      </p>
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
            Abrir WhatsApp para enviar manualmente
          </button>
        </div>
      )}

      <p className="wpp2-em-breve">
        <strong>Lembretes automáticos pelo WhatsApp:</strong> o domínio
        próprio da clínica já está ativo e o modelo de mensagem{' '}
        <em>lembrete_sessao</em> está em análise na Meta. Até a Meta aprovar e
        o envio automático ser ligado, nenhum lembrete automático é enviado —
        por enquanto, use só a confirmação manual acima, uma vez por sessão.
      </p>
    </section>
  );
}
