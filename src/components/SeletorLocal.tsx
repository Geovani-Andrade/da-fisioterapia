import type { TipoAtendimento } from '../types/clinica';

/**
 * Seletor grande Clínica / Domicílio.
 * O local é escolha de cada sessão: a preferência do paciente só
 * pré-seleciona, quem agenda sempre pode trocar.
 */
export function SeletorLocal({
  valor,
  onChange,
  rotulo = 'Local da sessão',
  idBase = 'local',
}: {
  valor: TipoAtendimento;
  onChange: (valor: TipoAtendimento) => void;
  rotulo?: string;
  idBase?: string;
}) {
  return (
    <div className="field field-full">
      <span className="seletor-local-rotulo" id={`${idBase}-rotulo`}>
        {rotulo}
      </span>
      <div
        className="seletor-local"
        role="group"
        aria-labelledby={`${idBase}-rotulo`}
      >
        <button
          type="button"
          className={`seletor-local-opcao${valor === 'clinica' ? ' on' : ''}`}
          aria-pressed={valor === 'clinica'}
          onClick={() => onChange('clinica')}
        >
          Clínica
        </button>
        <button
          type="button"
          className={`seletor-local-opcao${valor === 'domiciliar' ? ' on' : ''}`}
          aria-pressed={valor === 'domiciliar'}
          onClick={() => onChange('domiciliar')}
        >
          Domicílio
        </button>
      </div>
    </div>
  );
}

export function rotuloLocal(tipo?: string | null): string {
  return tipo === 'domiciliar' ? 'Domicílio' : 'Clínica';
}
