import { useMemo, useState } from 'react';

const PHI = 1.618;
const ALIQUOTA_ISS_PF_PADRAO = 5; // %
const ALIQUOTA_SIMPLES_PADRAO = 6; // %
const PERCENTUAL_PRO_LABORE_PADRAO = 28; // % (Fator R)
const TETO_INSS_REF = 7786.02;

function formatarMoeda(valor: number): string {
  return valor.toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  });
}

function calcularIrpfMensalEstimado(baseCalculo: number): number {
  if (baseCalculo <= 0) return 0;

  if (baseCalculo <= 2259.2) return 0;
  if (baseCalculo <= 2826.65) return baseCalculo * 0.075 - 169.44;
  if (baseCalculo <= 3751.05) return baseCalculo * 0.15 - 381.44;
  if (baseCalculo <= 4664.68) return baseCalculo * 0.225 - 662.77;
  return Math.max(0, baseCalculo * 0.275 - 896.0);
}

export function SimuladorTributarioView() {
  const [faturamentoTexto, setFaturamentoTexto] = useState('12000');
  const [despesasTexto, setDespesasTexto] = useState('2000');

  const resultado = useMemo(() => {
    const faturamento = Math.max(
      0,
      Number(faturamentoTexto.replace(',', '.')) || 0,
    );
    const despesas = Math.max(
      0,
      Number(despesasTexto.replace(',', '.')) || 0,
    );

    // Pessoa Física (INSS até o teto + ISS + IRPF estimado)
    const inssPf = Math.min(faturamento, TETO_INSS_REF) * 0.2;
    const issPf = faturamento * (ALIQUOTA_ISS_PF_PADRAO / 100);
    const baseIrpfPf = Math.max(0, faturamento - despesas - inssPf);
    const irpfPf = calcularIrpfMensalEstimado(baseIrpfPf);
    const impostoPf = inssPf + issPf + irpfPf;
    const liquidoPf = faturamento - despesas - impostoPf;

    // CNPJ (Simples Nacional + INSS 11% sobre pró-labore)
    const proLabore = faturamento * (PERCENTUAL_PRO_LABORE_PADRAO / 100);
    const inssPj = proLabore * 0.11;
    const simplesPj = faturamento * (ALIQUOTA_SIMPLES_PADRAO / 100);
    const impostoPj = simplesPj + inssPj;
    const liquidoPj = faturamento - despesas - impostoPj;

    return {
      impostoPf,
      liquidoPf,
      impostoPj,
      liquidoPj,
      diferencaLiquida: liquidoPj - liquidoPf,
    };
  }, [faturamentoTexto, despesasTexto]);

  const espacoAureoBase = Math.round(10 * PHI); // ~16px
  const espacoAureoMaior = Math.round(16 * PHI); // ~26px
  const larguraCentralAureaPct = `${(100 / PHI).toFixed(1)}%`; // ~61.8%

  return (
    <section>
      <h2>Simulador Tributário</h2>

      <div className="card" style={{ padding: `${espacoAureoBase}px` }}>
        <h3 style={{ marginTop: 0, textAlign: 'center' }}>
          Faturamento e Despesas do Mês
        </h3>
        <div className="form-grid">
          <div className="field">
            <label htmlFor="sim-fat">Faturamento mensal (R$)</label>
            <input
              id="sim-fat"
              type="text"
              value={faturamentoTexto}
              onChange={(e) => setFaturamentoTexto(e.target.value)}
            />
          </div>

          <div className="field">
            <label htmlFor="sim-desp">Despesas mensais (R$)</label>
            <input
              id="sim-desp"
              type="text"
              value={despesasTexto}
              onChange={(e) => setDespesasTexto(e.target.value)}
            />
          </div>
        </div>
      </div>

      <div
        className="summary-grid"
        style={{
          gap: `${espacoAureoBase}px`,
          marginTop: `${espacoAureoBase}px`,
          marginBottom: `${espacoAureoBase}px`,
        }}
      >
        <div className="summary-box" style={{ textAlign: 'center' }}>
          <span className="summary-label">Líquido Estimado (PF)</span>
          <span className="summary-value">
            {formatarMoeda(resultado.liquidoPf)}
          </span>
          <small style={{ color: 'var(--muted)' }}>
            Impostos/encargos: {formatarMoeda(resultado.impostoPf)}
          </small>
        </div>

        <div className="summary-box" style={{ textAlign: 'center' }}>
          <span className="summary-label">Líquido Estimado (CNPJ)</span>
          <span className="summary-value">
            {formatarMoeda(resultado.liquidoPj)}
          </span>
          <small style={{ color: 'var(--muted)' }}>
            Impostos/encargos: {formatarMoeda(resultado.impostoPj)}
          </small>
        </div>

        <div
          className="summary-box"
          style={{
            gridColumn: '1 / -1',
            width: larguraCentralAureaPct,
            minWidth: '240px',
            maxWidth: '100%',
            justifySelf: 'center',
            textAlign: 'center',
          }}
        >
          <span className="summary-label">Diferença Líquida (CNPJ - PF)</span>
          <span className="summary-value">
            {formatarMoeda(resultado.diferencaLiquida)}
          </span>
          <small style={{ color: 'var(--muted)' }}>
            {resultado.diferencaLiquida > 0
              ? 'Mais sobra no mês com CNPJ'
              : resultado.diferencaLiquida < 0
                ? 'Mais sobra no mês na PF'
                : 'Mesmo resultado líquido'}
          </small>
        </div>
      </div>

      <div
        className="card"
        style={{
          padding: `${espacoAureoBase}px`,
          marginTop: `${espacoAureoMaior}px`,
        }}
      >
        <h3 style={{ marginTop: 0, textAlign: 'center' }}>Resumo Rápido</h3>
        <p style={{ marginTop: 0, marginBottom: '8px', textAlign: 'center' }}>
          A simulação usa parâmetros padrão de referência (ISS de{' '}
          <strong>5%</strong> na PF, Simples Nacional de <strong>6%</strong> e
          pró-labore de <strong>28%</strong> no CNPJ) para mostrar quanto sobra
          líquido e quanto sai de imposto em cada formato.
        </p>
        <p style={{ marginBottom: 0, color: 'var(--muted)', textAlign: 'center' }}>
          Para ajustar alíquotas exatas do município, deduções ou enquadramento,
          vale confirmar diretamente com o contador.
        </p>
      </div>
    </section>
  );
}

export default SimuladorTributarioView;