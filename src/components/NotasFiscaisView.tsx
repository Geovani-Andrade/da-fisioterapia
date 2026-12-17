import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  criarRascunhoNotaFiscal,
  listarNotasFiscais,
  listarPacientes,
} from '../services/clinicaService';
import type { NotaFiscal, Paciente } from '../types/clinica';

const PHI = 1.618;
const BREAKPOINT_MOBILE = 820;

function verificarTelaMobile(): boolean {
  if (typeof window === 'undefined') return false;
  return window.innerWidth <= BREAKPOINT_MOBILE;
}

function formatarMoeda(valor: number): string {
  return valor.toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  });
}

function formatarData(iso: string): string {
  const data = new Date(iso);
  if (Number.isNaN(data.getTime())) return iso;
  return data.toLocaleDateString('pt-BR');
}

function montarTextoPrevia(nf: NotaFiscal): string {
  return [
    'PRÉVIA DE NFS-e (SEM VALOR FISCAL)',
    `Tomador: ${nf.paciente_nome}`,
    `CPF/CNPJ: ${nf.cpf_cnpj_tomador}`,
    `Data: ${formatarData(nf.created_at)}`,
    `Valor: ${formatarMoeda(nf.valor)}`,
    `Serviço: ${nf.descricao_servico}`,
  ].join('\n');
}

export function NotasFiscaisView() {
  const previaRef = useRef<HTMLDivElement | null>(null);
  const [isMobile, setIsMobile] = useState<boolean>(() => verificarTelaMobile());
  const [pacientes, setPacientes] = useState<Paciente[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [rascunhoSelecionadoId, setRascunhoSelecionadoId] = useState<
    string | null
  >(null);

  const [pacienteNfId, setPacienteNfId] = useState('');
  const [cpfCnpjTomador, setCpfCnpjTomador] = useState('');
  const [valorNfTexto, setValorNfTexto] = useState('');
  const [descricaoNf, setDescricaoNf] = useState(
    'Atendimento de Fisioterapia (sessão individual de 50 minutos)',
  );
  const [notasGeradas, setNotasGeradas] = useState<NotaFiscal[]>([]);

  useEffect(() => {
    function handleResize() {
      setIsMobile(verificarTelaMobile());
    }
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  useEffect(() => {
    async function carregar() {
      try {
        setCarregando(true);
        const [listaPacientes, listaNotas] = await Promise.all([
          listarPacientes(),
          listarNotasFiscais(),
        ]);

        const ativos = listaPacientes.filter((p) => p.ativo);
        setPacientes(ativos);
        setNotasGeradas(listaNotas);

        if (listaNotas.length > 0) {
          setRascunhoSelecionadoId(listaNotas[0].id);
        }

        if (ativos.length > 0) {
          setPacienteNfId(ativos[0].id);
          setValorNfTexto(String(ativos[0].valor_sessao));
        }
      } catch (err) {
        setErro(
          err instanceof Error
            ? err.message
            : 'Erro ao carregar dados de notas fiscais.',
        );
      } finally {
        setCarregando(false);
      }
    }

    void carregar();
  }, []);

  function handleTrocarPacienteNf(novoId: string) {
    setPacienteNfId(novoId);
    const encontrado = pacientes.find((p) => p.id === novoId);
    if (encontrado) {
      setValorNfTexto(String(encontrado.valor_sessao));
    }
  }

  async function handleGerarRascunhoNf(e: FormEvent) {
    e.preventDefault();
    const paciente = pacientes.find((p) => p.id === pacienteNfId);
    const valorNum = Number(valorNfTexto.replace(',', '.'));

    if (!paciente || Number.isNaN(valorNum) || valorNum <= 0) {
      setErro('Selecione o paciente e informe um valor válido para a nota.');
      return;
    }

    try {
      setSalvando(true);
      setErro(null);
      setAviso(null);

      const novaNota = await criarRascunhoNotaFiscal({
        paciente_id: paciente.id,
        paciente_nome: paciente.nome_completo,
        cpf_cnpj_tomador: cpfCnpjTomador.trim() || 'Não informado',
        descricao_servico: descricaoNf.trim(),
        valor: valorNum,
      });

      setNotasGeradas((atual) => [novaNota, ...atual]);
      setRascunhoSelecionadoId(novaNota.id);
      setAviso(
        `Prévia gerada para ${novaNota.paciente_nome} (${formatarMoeda(novaNota.valor)}).`,
      );
    } catch (err) {
      setErro(
        err instanceof Error
          ? err.message
          : 'Erro ao salvar rascunho de NFS-e.',
      );
    } finally {
      setSalvando(false);
    }
  }

  function handleAbrirRascunho(nf: NotaFiscal) {
    setRascunhoSelecionadoId(nf.id);
    setErro(null);
    setAviso(null);
    previaRef.current?.scrollIntoView({
      behavior: 'smooth',
      block: 'start',
    });
  }

  async function handleCopiarPrevia(nf: NotaFiscal) {
    try {
      await navigator.clipboard.writeText(montarTextoPrevia(nf));
      setErro(null);
      setAviso(`Prévia de ${nf.paciente_nome} copiada.`);
    } catch {
      setAviso(`Prévia de ${nf.paciente_nome} aberta para visualização.`);
    }
  }

  const espacoAureoBase = Math.round(10 * PHI); // ~16px
  const espacoAureoMaior = Math.round(16 * PHI); // ~26px
  const larguraCentralAureaPct = `${(100 / PHI).toFixed(1)}%`; // ~61.8%

  const rascunhoAtivo =
    notasGeradas.find((nf) => nf.id === rascunhoSelecionadoId) ??
    notasGeradas[0] ??
    null;

  return (
    <section>
      <h2>Notas Fiscais de Serviço (NFS-e)</h2>

      {aviso && (
        <div
          className="alert-success"
          role="status"
          style={{ textAlign: 'center', marginBottom: `${espacoAureoBase}px` }}
        >
          {aviso}
        </div>
      )}
      {erro && (
        <div
          className="alert-error"
          role="alert"
          style={{ textAlign: 'center', marginBottom: `${espacoAureoBase}px` }}
        >
          {erro}
        </div>
      )}

      <div
        className="card"
        style={{
          padding: `${espacoAureoBase}px`,
          marginBottom: `${espacoAureoBase}px`,
        }}
      >
        <h3 style={{ marginTop: 0, textAlign: 'center' }}>
          Preparar Prévia de NFS-e
        </h3>
        {carregando ? (
          <p style={{ textAlign: 'center' }}>Carregando dados...</p>
        ) : (
          <form onSubmit={handleGerarRascunhoNf} className="form-grid">
            <div className="field">
              <label htmlFor="nf-paciente">Paciente / Tomador</label>
              <select
                id="nf-paciente"
                value={pacienteNfId}
                onChange={(e) => handleTrocarPacienteNf(e.target.value)}
              >
                {pacientes.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.nome_completo}
                  </option>
                ))}
              </select>
            </div>

            <div className="field">
              <label htmlFor="nf-doc">CPF ou CNPJ do Tomador</label>
              <input
                id="nf-doc"
                type="text"
                value={cpfCnpjTomador}
                onChange={(e) => setCpfCnpjTomador(e.target.value)}
                placeholder="000.000.000-00"
              />
            </div>

            <div className="field">
              <label htmlFor="nf-valor">Valor do Serviço (R$)</label>
              <input
                id="nf-valor"
                type="text"
                value={valorNfTexto}
                onChange={(e) => setValorNfTexto(e.target.value)}
                required
              />
            </div>

            <div className="field field-full">
              <label htmlFor="nf-descricao">Discriminação do Serviço</label>
              <input
                id="nf-descricao"
                type="text"
                value={descricaoNf}
                onChange={(e) => setDescricaoNf(e.target.value)}
                required
              />
            </div>

            <div
              className="field field-full"
              style={{ display: 'flex', justifyContent: 'center' }}
            >
              <button
                type="submit"
                className="btn btn-primary"
                style={{
                  minWidth: isMobile ? larguraCentralAureaPct : '240px',
                }}
                disabled={salvando}
              >
                {salvando ? 'Gerando prévia...' : 'Gerar Prévia de NFS-e'}
              </button>
            </div>
          </form>
        )}
      </div>

      {!carregando && rascunhoAtivo && (
        <div
          ref={previaRef}
          className="card"
          style={{
            padding: `${espacoAureoBase}px`,
            marginBottom: `${espacoAureoBase}px`,
          }}
        >
          <div style={{ textAlign: 'center', marginBottom: '12px' }}>
            <h3 style={{ margin: '0 0 6px' }}>Prévia de NFS-e</h3>
            <span className="badge badge-pago">
              Prévia • Sem valor fiscal
            </span>
          </div>

          <div
            style={{
              padding: `${espacoAureoBase}px`,
              borderRadius: '12px',
              backgroundColor: 'var(--bg, #f8fafc)',
              border: '1px solid var(--border, #e2e8f0)',
              display: 'grid',
              gap: '8px',
              marginBottom: `${espacoAureoBase}px`,
            }}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                gap: '8px',
                flexWrap: 'wrap',
              }}
            >
              <span>
                <strong>Tomador:</strong> {rascunhoAtivo.paciente_nome}
              </span>
              <span>
                <strong>Data:</strong> {formatarData(rascunhoAtivo.created_at)}
              </span>
            </div>

            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                gap: '8px',
                flexWrap: 'wrap',
              }}
            >
              <span>
                <strong>CPF/CNPJ:</strong> {rascunhoAtivo.cpf_cnpj_tomador}
              </span>
              <span>
                <strong>Valor:</strong> {formatarMoeda(rascunhoAtivo.valor)}
              </span>
            </div>

            <div
              style={{
                paddingTop: '8px',
                borderTop: '1px solid var(--border, #e2e8f0)',
              }}
            >
              <strong>Discriminação do Serviço:</strong>
              <p style={{ margin: '4px 0 0', fontSize: '0.92rem' }}>
                {rascunhoAtivo.descricao_servico}
              </p>
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'center' }}>
            <button
              type="button"
              className="btn"
              style={{ minWidth: isMobile ? larguraCentralAureaPct : '220px' }}
              onClick={() => void handleCopiarPrevia(rascunhoAtivo)}
            >
              Copiar Prévia
            </button>
          </div>
        </div>
      )}

      {!carregando && notasGeradas.length > 0 && (
        <div
          className="card"
          style={{
            padding: `${espacoAureoBase}px`,
            marginTop: `${espacoAureoMaior}px`,
          }}
        >
          <h3 style={{ marginTop: 0, textAlign: 'center' }}>
            Prévias Salvas ({notasGeradas.length})
          </h3>

          {isMobile ? (
            <div style={{ display: 'grid', gap: `${espacoAureoBase}px` }}>
              {notasGeradas.map((nf) => {
                const aberta = rascunhoAtivo?.id === nf.id;
                return (
                  <article
                    key={nf.id}
                    style={{
                      padding: `${espacoAureoBase}px`,
                      borderRadius: '12px',
                      border: aberta
                        ? '1px solid var(--primary, #16a34a)'
                        : '1px solid var(--border, #e2e8f0)',
                      backgroundColor: 'var(--bg, #f8fafc)',
                      textAlign: 'center',
                    }}
                  >
                    <strong style={{ display: 'block', fontSize: '1rem' }}>
                      {nf.paciente_nome}
                    </strong>
                    <span
                      style={{
                        display: 'block',
                        fontSize: '0.84rem',
                        color: 'var(--muted, #64748b)',
                        marginTop: '2px',
                      }}
                    >
                      {formatarData(nf.created_at)} • {nf.cpf_cnpj_tomador}
                    </span>
                    <p style={{ margin: '10px 0', fontSize: '0.88rem' }}>
                      {nf.descricao_servico}
                    </p>
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'center',
                        alignItems: 'center',
                        gap: '10px',
                        marginBottom: '10px',
                        flexWrap: 'wrap',
                      }}
                    >
                      <strong>{formatarMoeda(nf.valor)}</strong>
                      <span className="badge badge-pago">Prévia</span>
                    </div>
                    <button
                      type="button"
                      className="btn"
                      style={{ width: larguraCentralAureaPct, margin: 0 }}
                      onClick={() => handleAbrirRascunho(nf)}
                    >
                      Abrir
                    </button>
                  </article>
                );
              })}
            </div>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Data</th>
                    <th>Paciente</th>
                    <th>CPF/CNPJ</th>
                    <th>Serviço</th>
                    <th>Valor</th>
                    <th>Tipo</th>
                    <th>Ação</th>
                  </tr>
                </thead>
                <tbody>
                  {notasGeradas.map((nf) => (
                    <tr key={nf.id}>
                      <td>{formatarData(nf.created_at)}</td>
                      <td>
                        <strong>{nf.paciente_nome}</strong>
                      </td>
                      <td>{nf.cpf_cnpj_tomador}</td>
                      <td>{nf.descricao_servico}</td>
                      <td>{formatarMoeda(nf.valor)}</td>
                      <td>
                        <span className="badge badge-pago">Prévia</span>
                      </td>
                      <td>
                        <button
                          type="button"
                          className="btn"
                          onClick={() => handleAbrirRascunho(nf)}
                        >
                          Abrir
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </section>
  );
}