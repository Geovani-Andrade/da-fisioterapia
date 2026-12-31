import type { EnderecoPartes } from '../utils/endereco';

// Campos de endereço separados, usados no cadastro da equipe, na edição
// do paciente e no Meu cadastro. Letras grandes e toque fácil no celular.
interface CamposEnderecoProps {
  /** Prefixo dos ids, para não repetir id quando há dois formulários. */
  prefixoId: string;
  valor: EnderecoPartes;
  onChange: (valor: EnderecoPartes) => void;
}

export function CamposEndereco({
  prefixoId,
  valor,
  onChange,
}: CamposEnderecoProps) {
  function atualizar(campo: keyof EnderecoPartes, texto: string) {
    onChange({ ...valor, [campo]: texto });
  }

  return (
    <>
      <div className="field field-full">
        <p className="endereco-titulo">
          Endereço da consulta{' '}
          <small>
            (cidade, bairro, rua e número ajudam a chegar sem demora)
          </small>
        </p>
      </div>
      <div className="field">
        <label htmlFor={`${prefixoId}-cidade`}>Cidade *</label>
        <input
          id={`${prefixoId}-cidade`}
          type="text"
          autoComplete="address-level2"
          value={valor.cidade}
          onChange={(e) => atualizar('cidade', e.target.value)}
          placeholder="Ex.: Itajubá"
          required
        />
      </div>
      <div className="field">
        <label htmlFor={`${prefixoId}-bairro`}>Bairro *</label>
        <input
          id={`${prefixoId}-bairro`}
          type="text"
          autoComplete="address-level3"
          value={valor.bairro}
          onChange={(e) => atualizar('bairro', e.target.value)}
          placeholder="Ex.: Centro"
          required
        />
      </div>
      <div className="field">
        <label htmlFor={`${prefixoId}-rua`}>Rua *</label>
        <input
          id={`${prefixoId}-rua`}
          type="text"
          autoComplete="street-address"
          value={valor.rua}
          onChange={(e) => atualizar('rua', e.target.value)}
          placeholder="Ex.: Rua Padre Marçal Ribeiro"
          required
        />
      </div>
      <div className="field">
        <label htmlFor={`${prefixoId}-numero`}>Número *</label>
        <input
          id={`${prefixoId}-numero`}
          type="text"
          inputMode="text"
          autoComplete="off"
          value={valor.numero}
          onChange={(e) => atualizar('numero', e.target.value)}
          placeholder="Ex.: 253 ou 253, casa 2"
          required
        />
      </div>
      <div className="field field-full endereco-referencia">
        <label htmlFor={`${prefixoId}-referencia`}>
          Ponto de referência{' '}
          <small>(se tiver, ajuda muito a achar a casa)</small>
        </label>
        <input
          id={`${prefixoId}-referencia`}
          type="text"
          autoComplete="off"
          value={valor.pontoReferencia}
          onChange={(e) => atualizar('pontoReferencia', e.target.value)}
          placeholder="Ex.: perto da padaria, portão verde, ao lado da igreja"
        />
      </div>
    </>
  );
}
