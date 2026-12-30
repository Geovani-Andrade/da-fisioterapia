import { useEffect, useState } from 'react';
import {
  carregarMeuPerfilPublico,
  salvarMeuPerfilPublico,
  type MeuPerfilPublico,
} from '../services/clinicaService';
import { AREAS_ATUACAO, chamadaDasAreas, separarAreas } from '../utils/areasAtuacao';

const VAZIO: MeuPerfilPublico = {
  chamada: '', bio: '', especialidades: '', cidade: '',
  anos_experiencia: '', formacao: '', locais_trabalho: '',
  foto_url: '', exibir_whatsapp: false, publicado: false,
};

export function MeuPerfilFisioView() {
  const [perfil, setPerfil] = useState<MeuPerfilPublico>(VAZIO);
  const [carregando, setCarregando] = useState(true);
  const [salvando, setSalvando] = useState(false);
  const [mensagem, setMensagem] = useState('');
  const [erro, setErro] = useState('');

  useEffect(() => {
    carregarMeuPerfilPublico()
      .then((p) => { if (p) setPerfil(p); })
      .catch((e) => setErro(e instanceof Error ? e.message : 'Erro ao carregar.'))
      .finally(() => setCarregando(false));
  }, []);

  function campo(nome: keyof MeuPerfilPublico) {
    return {
      value: perfil[nome] as string,
      onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
        setPerfil((p) => ({ ...p, [nome]: e.target.value })),
    };
  }

  const areasSelecionadas = separarAreas(perfil.especialidades);
  // Áreas antigas digitadas à mão (fora da lista) continuam marcáveis,
  // para a fisio poder manter ou desmarcar sem perder o que já tinha.
  const areasAntigas = areasSelecionadas.filter(
    (area) => !(AREAS_ATUACAO as readonly string[]).includes(area),
  );

  function alternarArea(area: string, marcada: boolean) {
    const atuais = separarAreas(perfil.especialidades);
    const areas = marcada
      ? [...atuais, area]
      : atuais.filter((a) => a !== area);
    setPerfil((p) => ({
      ...p,
      especialidades: areas.join(', '),
      chamada: chamadaDasAreas(areas),
    }));
  }

  async function salvar(publicado: boolean) {
    const areas = separarAreas(perfil.especialidades);
    if (publicado && areas.length === 0) {
      setMensagem('');
      setErro('Marque pelo menos uma área de atuação para publicar o perfil.');
      return;
    }
    setSalvando(true); setMensagem(''); setErro('');
    try {
      const novo = {
        ...perfil,
        especialidades: areas.join(', '),
        chamada: chamadaDasAreas(areas),
        publicado,
      };
      await salvarMeuPerfilPublico(novo);
      setPerfil(novo);
      setMensagem(publicado
        ? 'Perfil publicado! Já aparece na página de entrada.'
        : 'Salvo como rascunho, sem aparecer para o público.');
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Erro ao salvar.');
    } finally { setSalvando(false); }
  }

  if (carregando) return <p className="lp2-vazio">Carregando seu perfil…</p>;

  return (
    <section className="mp2">
      <h2 className="mp2-titulo">Meu perfil público</h2>
      <p className="mp2-sub">
        É o cartão que o paciente vê na página de entrada ao escolher a
        fisioterapeuta. {perfil.publicado ? 'Publicado.' : 'Ainda não publicado.'}
      </p>
      {mensagem && <p className="mp2-msg" role="status">{mensagem}</p>}
      {erro && <p className="mp2-msg mp2-msg-erro" role="alert">{erro}</p>}
      <form className="mp2-form" onSubmit={(e) => { e.preventDefault(); void salvar(perfil.publicado); }}>
        <fieldset className="mp2-areas">
          <legend>Área de atuação</legend>
          <p className="mp2-areas-dica">
            Marque todas as que você atende. A primeira marcada aparece em
            destaque no seu cartão.
          </p>
          <div className="mp2-areas-lista">
            {[...AREAS_ATUACAO, ...areasAntigas].map((area) => {
              const marcada = areasSelecionadas.includes(area);
              return (
                <label key={area} className={`mp2-area${marcada ? ' mp2-area-marcada' : ''}`}>
                  <input
                    type="checkbox"
                    checked={marcada}
                    onChange={(e) => alternarArea(area, e.target.checked)}
                  />
                  <span>{area}</span>
                </label>
              );
            })}
          </div>
        </fieldset>
        <label className="mp2-campo"><span>Cidade</span><input {...campo('cidade')} placeholder="Ex.: Itajubá/MG" /></label>
        <label className="mp2-campo"><span>Anos de experiência</span><input {...campo('anos_experiencia')} inputMode="numeric" placeholder="Ex.: 8" /></label>
        <label className="mp2-campo"><span>Sobre você</span><textarea {...campo('bio')} rows={4} placeholder="Conte sua trajetória em poucas linhas, sem prometer resultado." /></label>
        <label className="mp2-campo"><span>Formação</span><textarea {...campo('formacao')} rows={3} placeholder="Graduação, pós, cursos" /></label>
        <label className="mp2-campo"><span>Onde já trabalhou</span><textarea {...campo('locais_trabalho')} rows={3} placeholder="Clínicas, hospitais, home care" /></label>
        <label className="mp2-campo"><span>Foto (link da imagem)</span><input {...campo('foto_url')} placeholder="https://…" /></label>
        <label className="mp2-check">
          <input type="checkbox" checked={perfil.exibir_whatsapp}
            onChange={(e) => setPerfil((p) => ({ ...p, exibir_whatsapp: e.target.checked }))} />
          Mostrar meu WhatsApp no perfil
        </label>
        <div className="mp2-acoes">
          <button type="submit" className="btn" disabled={salvando}>Salvar rascunho</button>
          {perfil.publicado ? (
            <button type="button" className="btn" disabled={salvando} onClick={() => void salvar(false)}>
              Despublicar
            </button>
          ) : (
            <button type="button" className="btn btn-primary" disabled={salvando} onClick={() => void salvar(true)}>
              Publicar perfil
            </button>
          )}
        </div>
      </form>

      <h3 className="mp2-previa-titulo">Como o paciente vê</h3>
      <article className="lp2-fisio-card">
        {perfil.foto_url
          ? <img className="lp2-avatar lp2-avatar-foto" src={perfil.foto_url} alt="" />
          : <span className="lp2-avatar" aria-hidden="true">F</span>}
        <div className="lp2-fisio-info">
          <strong>Seu nome</strong>
          <span>
            {areasSelecionadas.length > 0
              ? 'Fisioterapeuta'
              : perfil.chamada || 'Fisioterapeuta'}
            {perfil.cidade ? ` · ${perfil.cidade}` : ''}
          </span>
          {areasSelecionadas.length > 0 && (
            <span className="lp2-areas">
              {areasSelecionadas.map((area) => (
                <span key={area} className="lp2-area-chip">{area}</span>
              ))}
            </span>
          )}
        </div>
        <div className="lp2-perfil-detalhe">
          {perfil.bio && <p>{perfil.bio}</p>}
          {perfil.formacao && <p><strong>Formação:</strong> {perfil.formacao}</p>}
          {perfil.locais_trabalho && <p><strong>Onde já trabalhou:</strong> {perfil.locais_trabalho}</p>}
        </div>
      </article>
    </section>
  );
}
