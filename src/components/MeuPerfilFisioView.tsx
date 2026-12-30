import { useEffect, useState } from 'react';
import {
  carregarMeuPerfilPublico,
  salvarMeuPerfilPublico,
  type MeuPerfilPublico,
} from '../services/clinicaService';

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

  async function salvar(publicado: boolean) {
    setSalvando(true); setMensagem(''); setErro('');
    try {
      const novo = { ...perfil, publicado };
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
        <label className="mp2-campo"><span>Chamada curta</span><input {...campo('chamada')} placeholder="Ex.: Fisioterapia neurológica e Pilates" /></label>
        <label className="mp2-campo"><span>Especialidades</span><input {...campo('especialidades')} placeholder="Ex.: Neurológica, ortopedia, domiciliar" /></label>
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
          <span>{perfil.chamada || 'Fisioterapeuta'}</span>
          {(perfil.especialidades || perfil.cidade) && (
            <span>{[perfil.especialidades, perfil.cidade].filter(Boolean).join(' · ')}</span>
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
