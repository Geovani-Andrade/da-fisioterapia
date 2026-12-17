import { useEffect, useState, type FormEvent } from 'react';
import {
  criarRascunhoNotaFiscal,
  listarNotasFiscais,
  listarPacientes,
} from '../services/clinicaService';
import type { NotaFiscal, Paciente } from '../types/clinica';

const PHI = 1.618;
const BREAKPOINT_MOBILE = 820;
const CONECTORES_NOME = new Set(['da', 'de', 'do', 'das', 'dos', 'e']);

function verificarTelaMobile(): boolean {
  if (typeof window === 'undefined') return false;
  return window.innerWidth <= BREAKPOINT_MOBILE;
}

function formatarNomeProprio(nome: string): string {
  const limpo = nome.trim().replace(/\s+/g, ' ');
  if (!limpo) return '';

  return limpo
    .toLowerCase()
    .split(' ')
    .map((palavra, indice) => {
      if (indice > 0 && CONECTORES_NOME.has(palavra)) {
        return palavra;
      }
      return palavra.charAt(0).toUpperCase() + palavra.slice(1);
    })
    .join(' ');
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

function escaparHtml(texto: string): string {
  return texto
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function abrirDocumentoPreviaNfse(nf: NotaFiscal): boolean {
  const janela = window.open('', '_blank', 'width=840,height=920');
  if (!janela) return false;

  const numeroPrevia = nf.id ? nf.id.slice(0, 8).toUpperCase() : '00000001';
  const dataEmissao = formatarData(nf.created_at);
  const valorFormatado = formatarMoeda(nf.valor);
  const nomeTomador = escaparHtml(formatarNomeProprio(nf.paciente_nome));
  const docTomador = escaparHtml(nf.cpf_cnpj_tomador || 'Não informado');
  const descricao = escaparHtml(nf.descricao_servico);

  const html = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Prévia NFS-e #${numeroPrevia} - ${nomeTomador}</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 24px;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: #f1f5f9;
      color: #0f172a;
    }
    .toolbar {
      max-width: 780px;
      margin: 0 auto 16px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
      flex-wrap: wrap;
    }
    .btn-print {
      background: #0284c7;
      color: #fff;
      border: none;
      padding: 10px 18px;
      border-radius: 8px;
      font-size: 14px;
      font-weight: 600;
      cursor: pointer;
    }
    .btn-close {
      background: #fff;
      color: #334155;
      border: 1px solid #cbd5e1;
      padding: 10px 16px;
      border-radius: 8px;
      font-size: 14px;
      cursor: pointer;
    }
    .sheet {
      max-width: 780px;
      margin: 0 auto;
      background: #fff;
      border: 1px solid #94a3b8;
      border-radius: 4px;
      overflow: hidden;
      box-shadow: 0 8px 24px rgba(15, 23, 42, 0.08);
    }
    .watermark {
      background: #fef3c7;
      color: #92400e;
      text-align: center;
      font-size: 12px;
      font-weight: 700;
      letter-spacing: 0.06em;
      padding: 8px 12px;
      border-bottom: 1px solid #f59e0b;
      text-transform: uppercase;
    }
    .header {
      display: flex;
      justify-content: space-between;
      align-items: stretch;
      border-bottom: 1px solid #94a3b8;
    }
    .header-left {
      padding: 18px 20px;
      flex: 1.618;
      border-right: 1px solid #94a3b8;
    }
    .header-left h1 {
      margin: 0 0 4px;
      font-size: 18px;
    }
    .header-left p {
      margin: 0;
      font-size: 12px;
      color: #475569;
    }
    .header-right {
      padding: 14px 18px;
      flex: 1;
      text-align: right;
      display: flex;
      flex-direction: column;
      justify-content: center;
      gap: 4px;
      font-size: 12px;
    }
    .header-right strong {
      font-size: 15px;
      color: #0f172a;
    }
    .section {
      border-bottom: 1px solid #94a3b8;
      padding: 14px 20px;
    }
    .section-title {
      font-size: 11px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: #475569;
      margin: 0 0 10px;
    }
    .grid-2 {
      display: grid;
      grid-template-columns: 1.618fr 1fr;
      gap: 12px;
      font-size: 13px;
    }
    .field-label {
      display: block;
      font-size: 11px;
      color: #64748b;
      margin-bottom: 2px;
    }
    .desc-box {
      font-size: 13px;
      line-height: 1.5;
      min-height: 90px;
      white-space: pre-wrap;
    }
    .total-bar {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 16px 20px;
      background: #f8fafc;
      font-size: 15px;
      font-weight: 700;
    }
    .footer {
      padding: 12px 20px;
      font-size: 11px;
      color: #64748b;
      text-align: center;
      border-top: 1px solid #cbd5e1;
    }
    @media print {
      body { background: #fff; padding: 0; }
      .toolbar { display: none; }
      .sheet { border: 1px solid #000; box-shadow: none; max-width: 100%; }
    }
    @media (max-width: 600px) {
      body { padding: 12px; }
      .header { flex-direction: column; }
      .header-left { border-right: none; border-bottom: 1px solid #94a3b8; }
      .header-right { text-align: left; }
      .grid-2 { grid-template-columns: 1fr; }
    }
  </style>
</head>
<body>
  <div class="toolbar">
    <button type="button" class="btn-print" onclick="window.print()">Imprimir / Salvar PDF</button>
    <button type="button" class="btn-close" onclick="window.close()">Fechar</button>
  </div>

  <main class="sheet">
    <div class="watermark">Prévia de NFS-e • Documento sem valor fiscal</div>

    <header class="header">
      <div class="header-left">
        <h1>DA Fisioterapia</h1>
        <p>Prestador de Serviços de Fisioterapia</p>
      </div>
      <div class="header-right">
        <span>Nº da Prévia</span>
        <strong>#${numeroPrevia}</strong>
        <span>Data: ${dataEmissao}</span>
      </div>
    </header>

    <section class="section">
      <h2 class="section-title">Tomador de Serviços</h2>
      <div class="grid-2">
        <div>
          <span class="field-label">Nome / Razão Social</span>
          <strong>${nomeTomador}</strong>
        </div>
        <div>
          <span class="field-label">CPF / CNPJ</span>
          <strong>${docTomador}</strong>
        </div>
      </div>
    </section>

    <section class="section">
      <h2 class="section-title">Discriminação dos Serviços</h2>
      <div class="desc-box">${descricao}</div>
    </section>

    <div class="total-bar">
      <span>VALOR TOTAL DO SERVIÇO</span>
      <span>${valorFormatado}</span>
    </div>

    <footer class="footer">
      Este documento é apenas uma visualização prévia gerada para conferência antes da emissão oficial da NFS-e.
    </footer>
  </main>
</body>
</html>`;

  janela.document.open();
  janela.document.write(html);
  janela.document.close();
  return true;
}

export function NotasFiscaisView() {
  const [isMobile, setIsMobile] = useState<boolean>(() => verificarTelaMobile());
  const [pacientes, setPacientes] = useState<Paciente[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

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

      const nomeFormatado = formatarNomeProprio(paciente.nome_completo);
      const novaNota = await criarRascunhoNotaFiscal({
        paciente_id: paciente.id,
        paciente_nome: nomeFormatado,
        cpf_cnpj_tomador: cpfCnpjTomador.trim() || 'Não informado',
        descricao_servico: descricaoNf.trim(),
        valor: valorNum,
      });

      setNotasGeradas((atual) => [novaNota, ...atual]);
      const abriu = abrirDocumentoPreviaNfse(novaNota);
      setAviso(
        abriu
          ? `Prévia gerada e aberta para ${formatarNomeProprio(novaNota.paciente_nome)}.`
          : `Prévia salva para ${formatarNomeProprio(novaNota.paciente_nome)}. Toque em "Abrir" na lista abaixo.`,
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
    setErro(null);
    const abriu = abrirDocumentoPreviaNfse(nf);
    if (!abriu) {
      setErro(
        'O navegador bloqueou a nova aba. Permita pop-ups para visualizar a prévia em PDF.',
      );
      return;
    }
    setAviso(
      `Documento de prévia aberto para ${formatarNomeProprio(nf.paciente_nome)}.`,
    );
  }

  const espacoAureoBase = Math.round(10 * PHI); // ~16px
  const espacoAureoMaior = Math.round(16 * PHI); // ~26px
  const larguraCentralAureaPct = `${(100 / PHI).toFixed(1)}%`; // ~61.8%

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
                    {formatarNomeProprio(p.nome_completo)}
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
              {notasGeradas.map((nf) => (
                <article
                  key={nf.id}
                  style={{
                    padding: `${espacoAureoBase}px`,
                    borderRadius: '12px',
                    border: '1px solid var(--border, #e2e8f0)',
                    backgroundColor: 'var(--bg, #f8fafc)',
                    textAlign: 'center',
                  }}
                >
                  <strong style={{ display: 'block', fontSize: '1rem' }}>
                    {formatarNomeProprio(nf.paciente_nome)}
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
              ))}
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
                        <strong>{formatarNomeProprio(nf.paciente_nome)}</strong>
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