import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  cadastrarPaciente,
  listarResumoFinanceiroPacientes,
  quitarProximaSessaoPendente,
  registrarAtendimento,
} from '../services/clinicaService';
import type {
  ResumoFinanceiroPaciente,
  TipoAtendimento,
} from '../types/clinica';

type ModoPacientesView = 'cadastro' | 'financeiro' | 'todos';

interface PacientesViewProps {
  modo?: ModoPacientesView;
}

function formatarMoeda(valor: number): string {
  return valor.toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  });
}

function formatarTipoAtendimento(tipo: TipoAtendimento): string {
  return tipo === 'domiciliar' ? 'Domiciliar' : 'Clínica';
}

export function PacientesView({ modo = 'todos' }: PacientesViewProps) {
  const [pacientes, setPacientes] = useState<ResumoFinanceiroPaciente[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [mensagemSucesso, setMensagemSucesso] = useState<string | null>(null);

  const [nomeCompleto, setNomeCompleto] = useState('');
  const [telefone, setTelefone] = useState('');
  const [tipoAtendimento, setTipoAtendimento] =
    useState<TipoAtendimento>('clinica');
  const [endereco, setEndereco] = useState('');
  const [valorSessao, setValorSessao] = useState('');
  const [observacoes, setObservacoes] = useState('');
  const [salvando, setSalvando] = useState(false);

  async function carregarDados() {
    try {
      setCarregando(true);
      setErro(null);
      const lista = await listarResumoFinanceiroPacientes();
      setPacientes(lista);
    } catch (err) {
      setErro(
        err instanceof Error ? err.message : 'Erro ao carregar pacientes.',
      );
    } finally {
      setCarregando(false);
    }
  }

  useEffect(() => {
    carregarDados();
  }, []);

  const totaisGerais = useMemo(() => {
    return pacientes.reduce(
      (acc, p) => {
        acc.realizadas += Number(p.total_sessoes_realizadas ?? 0);
        acc.pagas += Number(p.sessoes_pagas ?? 0);
        acc.aReceberQtd += Number(p.sessoes_a_receber ?? 0);
        acc.valorAReceber += Number(p.valor_a_receber ?? 0);
        acc.valorRecebido += Number(p.valor_recebido ?? 0);
        return acc;
      },
      {
        realizadas: 0,
        pagas: 0,
        aReceberQtd: 0,
        valorAReceber: 0,
        valorRecebido: 0,
      },
    );
  }, [pacientes]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();

    const valorNumerico = Number(valorSessao.replace(',', '.'));
    if (
      !nomeCompleto.trim() ||
      Number.isNaN(valorNumerico) ||
      valorNumerico < 0
    ) {
      setErro('Informe o nome completo e um valor de sessão válido.');
      return;
    }

    try {
      setSalvando(true);
      setErro(null);
      setMensagemSucesso(null);

      await cadastrarPaciente({
        nome_completo: nomeCompleto.trim(),
        telefone: telefone.trim() || null,
        tipo_atendimento: tipoAtendimento,
        endereco:
          tipoAtendimento === 'domiciliar' ? endereco.trim() || null : null,
        valor_sessao: valorNumerico,
        ativo: true,
        observacoes: observacoes.trim() || null,
      });

      setNomeCompleto('');
      setTelefone('');
      setEndereco('');
      setValorSessao('');
      setObservacoes('');
      setMensagemSucesso('Paciente cadastrado com sucesso.');

      await carregarDados();
    } catch (err) {
      setErro(
        err instanceof Error ? err.message : 'Erro ao cadastrar paciente.',
      );
    } finally {
      setSalvando(false);
    }
  }

  async function handleSessaoAReceber(paciente: ResumoFinanceiroPaciente) {
    try {
      setErro(null);
      setMensagemSucesso(null);
      const agoraIso = new Date().toISOString();

      await registrarAtendimento({
        paciente_id: paciente.id,
        data_hora: agoraIso,
        duracao_minutos: 50,
        tipo_atendimento: paciente.tipo_atendimento,
        status: 'realizado',
        valor: paciente.valor_sessao,
        pago: false,
        data_pagamento: null,
        observacoes: null,
      });

      setMensagemSucesso(
        `Sessão a receber lançada para ${paciente.nome_completo}.`,
      );
      await carregarDados();
    } catch (err) {
      setErro(
        err instanceof Error ? err.message : 'Erro ao lançar sessão a receber.',
      );
    }
  }

  async function handleSessaoPaga(paciente: ResumoFinanceiroPaciente) {
    try {
      setErro(null);
      setMensagemSucesso(null);
      const resultado = await quitarProximaSessaoPendente(paciente);
      setMensagemSucesso(
        resultado === 'quitada'
          ? `Uma sessão pendente de ${paciente.nome_completo} foi quitada.`
          : `Sessão paga adiantada registrada para ${paciente.nome_completo}.`,
      );
      await carregarDados();
    } catch (err) {
      setErro(
        err instanceof Error ? err.message : 'Erro ao registrar sessão paga.',
      );
    }
  }

  const mostrarCadastro = modo === 'cadastro' || modo === 'todos';
  const mostrarFinanceiro = modo === 'financeiro' || modo === 'todos';

  return (
    <section>
      <h2>
        {modo === 'cadastro'
          ? 'Cadastro de Pacientes'
          : modo === 'financeiro'
            ? 'Controle / Resumo Financeiro'
            : 'Pacientes e Resumo Financeiro'}
      </h2>

      {mostrarCadastro && (
        <form onSubmit={handleSubmit} className="card">
          <div className="form-grid">
            <div className="field">
              <label htmlFor="nome-paciente">Nome completo</label>
              <input
                id="nome-paciente"
                type="text"
                value={nomeCompleto}
                onChange={(e) => setNomeCompleto(e.target.value)}
                placeholder="Ex.: Maria Clara Silva"
                required
              />
            </div>

            <div className="field">
              <label htmlFor="telefone-paciente">Telefone</label>
              <input
                id="telefone-paciente"
                type="text"
                value={telefone}
                onChange={(e) => setTelefone(e.target.value)}
                placeholder="Ex.: (35) 99999-9999"
              />
            </div>

            <div className="field">
              <label htmlFor="tipo-atendimento">Tipo de atendimento</label>
              <select
                id="tipo-atendimento"
                value={tipoAtendimento}
                onChange={(e) =>
                  setTipoAtendimento(e.target.value as TipoAtendimento)
                }
              >
                <option value="clinica">Clínica</option>
                <option value="domiciliar">Domiciliar</option>
              </select>
            </div>

            {tipoAtendimento === 'domiciliar' && (
              <div className="field">
                <label htmlFor="endereco-paciente">Endereço</label>
                <input
                  id="endereco-paciente"
                  type="text"
                  value={endereco}
                  onChange={(e) => setEndereco(e.target.value)}
                  placeholder="Rua, número e bairro"
                />
              </div>
            )}

            <div className="field">
              <label htmlFor="valor-sessao">Valor da sessão (R$)</label>
              <input
                id="valor-sessao"
                type="text"
                value={valorSessao}
                onChange={(e) => setValorSessao(e.target.value)}
                placeholder="Ex.: 120 ou 120,00"
                required
              />
            </div>

            <div className="field field-full">
              <label htmlFor="observacoes-paciente">Observações</label>
              <textarea
                id="observacoes-paciente"
                value={observacoes}
                onChange={(e) => setObservacoes(e.target.value)}
                placeholder="Detalhes clínicos, histórico, restrições, queixas, evolução..."
                rows={4}
              />
            </div>
          </div>

          <div style={{ marginTop: '14px' }}>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={salvando}
            >
              {salvando ? 'Salvando...' : 'Cadastrar Paciente'}
            </button>
          </div>
        </form>
      )}

      {mensagemSucesso && (
        <div className="alert-success" role="status">
          {mensagemSucesso}
        </div>
      )}
      {erro && (
        <div className="alert-error" role="alert">
          {erro}
        </div>
      )}

      {mostrarFinanceiro && (
        <>
          {!carregando && pacientes.length > 0 && (
            <div className="summary-grid">
              <div className="summary-box">
                <span className="summary-label">Total Realizadas</span>
                <span className="summary-value">{totaisGerais.realizadas}</span>
              </div>
              <div className="summary-box">
                <span className="summary-label">Sessões Pagas</span>
                <span className="summary-value">{totaisGerais.pagas}</span>
              </div>
              <div className="summary-box">
                <span className="summary-label">A Receber (Qtd)</span>
                <span className="summary-value">{totaisGerais.aReceberQtd}</span>
              </div>
              <div className="summary-box">
                <span className="summary-label">Valor a Receber</span>
                <span className="summary-value">
                  {formatarMoeda(totaisGerais.valorAReceber)}
                </span>
              </div>
              <div className="summary-box">
                <span className="summary-label">Valor Recebido</span>
                <span className="summary-value">
                  {formatarMoeda(totaisGerais.valorRecebido)}
                </span>
              </div>
            </div>
          )}

          {carregando ? (
            <div className="card">Carregando pacientes...</div>
          ) : pacientes.length === 0 ? (
            <div className="card">Nenhum paciente cadastrado ainda.</div>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Paciente</th>
                    <th>Tipo</th>
                    <th>Valor Sessão</th>
                    <th>Realizadas</th>
                    <th>Sessões Pagas</th>
                    <th>A Receber (Qtd)</th>
                    <th>Valor a Receber</th>
                    <th>Valor Recebido</th>
                    <th>Ações</th>
                  </tr>
                </thead>
                <tbody>
                  {pacientes.map((p) => (
                    <tr key={p.id}>
                      <td>
                        <strong>{p.nome_completo}</strong>
                      </td>
                      <td>{formatarTipoAtendimento(p.tipo_atendimento)}</td>
                      <td>{formatarMoeda(p.valor_sessao)}</td>
                      <td>{p.total_sessoes_realizadas}</td>
                      <td>{p.sessoes_pagas}</td>
                      <td>{p.sessoes_a_receber}</td>
                      <td>{formatarMoeda(p.valor_a_receber)}</td>
                      <td>{formatarMoeda(p.valor_recebido)}</td>
                      <td>
                        <div className="actions-group">
                          <button
                            type="button"
                            className="btn"
                            onClick={() => handleSessaoAReceber(p)}
                          >
                            + Sessão (A Receber)
                          </button>
                          <button
                            type="button"
                            className="btn btn-success"
                            onClick={() => handleSessaoPaga(p)}
                          >
                            + Sessão (Paga)
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </section>
  );
}