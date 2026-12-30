import { useState, type FormEvent } from 'react';
import { supabase } from '../services/supabase';
import {
  WHATSAPP_CLINICA_EXIBICAO,
  urlWhatsAppAjudaAcesso,
} from '../utils/contato';
import { traduzirErro } from '../utils/erros';
import { CampoSenha } from './LoginView';

interface NovaSenhaViewProps {
  /** Link de recuperação vencido/já usado: mostra como pedir outro. */
  linkExpirado?: boolean;
  /** Depois de trocar a senha (ou desistir): volta para a tela de login. */
  onVoltarLogin: () => void;
  /** Pede um novo link: abre a tela "Esqueci minha senha". */
  onPedirNovoLink: () => void;
}

function AjudaWhatsApp() {
  return (
    <div
      style={{
        marginTop: '18px',
        padding: '14px',
        borderRadius: '12px',
        backgroundColor: 'var(--bg, #f1f5f9)',
        fontSize: '1rem',
        lineHeight: 1.5,
        textAlign: 'center',
      }}
    >
      <p style={{ margin: '0 0 10px' }}>
        Não conseguiu? Peça ajuda pelo WhatsApp da clínica:{' '}
        <strong>{WHATSAPP_CLINICA_EXIBICAO}</strong>
      </p>
      <a
        href={urlWhatsAppAjudaAcesso()}
        target="_blank"
        rel="noreferrer"
        className="btn btn-primary"
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          minHeight: '48px',
          textDecoration: 'none',
        }}
      >
        Pedir ajuda no WhatsApp
      </a>
    </div>
  );
}

// Tela que abre quando a pessoa volta do link "esqueci minha senha"
// enviado por e-mail (sessão de recuperação do Supabase).
export function NovaSenhaView({
  linkExpirado = false,
  onVoltarLogin,
  onPedirNovoLink,
}: NovaSenhaViewProps) {
  const [novaSenha, setNovaSenha] = useState('');
  const [confirmarSenha, setConfirmarSenha] = useState('');
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [sucesso, setSucesso] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setErro(null);

    if (novaSenha.length < 6) {
      setErro('A senha deve ter pelo menos 6 caracteres.');
      return;
    }
    if (novaSenha !== confirmarSenha) {
      setErro(
        'As senhas não conferem. Confira a senha nova e a confirmação e tente de novo.',
      );
      return;
    }

    try {
      setCarregando(true);
      const { error } = await supabase.auth.updateUser({
        password: novaSenha,
      });
      if (error) {
        setErro(traduzirErro(error, 'Não foi possível trocar a senha agora.'));
        return;
      }
      // Limpa o link de recuperação da barra de endereço e encerra a
      // sessão temporária: a pessoa entra de novo já com a senha nova.
      window.history.replaceState(
        null,
        '',
        window.location.pathname + window.location.search,
      );
      await supabase.auth.signOut();
      setSucesso(true);
    } catch (err) {
      setErro(traduzirErro(err, 'Não foi possível trocar a senha agora.'));
    } finally {
      setCarregando(false);
    }
  }

  return (
    <section style={{ maxWidth: '420px', margin: '0 auto', paddingTop: '8px' }}>
      <h2 style={{ textAlign: 'center', marginBottom: '18px' }}>
        Criar senha nova
      </h2>

      {erro && (
        <div className="alert-error" role="alert" style={{ textAlign: 'center' }}>
          {erro}
        </div>
      )}

      <div className="card" style={{ padding: '24px 20px', borderRadius: '16px' }}>
        {linkExpirado ? (
          <>
            <p style={{ fontSize: '1rem', lineHeight: 1.55, marginTop: 0 }}>
              Este link venceu ou já foi usado. Não se preocupe: peça um link
              novo e ele chega no seu e-mail em instantes.
            </p>
            <button
              type="button"
              className="btn btn-primary"
              style={{ width: '100%', minHeight: '48px' }}
              onClick={onPedirNovoLink}
            >
              Pedir um link novo
            </button>
            <AjudaWhatsApp />
          </>
        ) : sucesso ? (
          <>
            <div
              className="alert-success"
              role="status"
              style={{ textAlign: 'center', fontSize: '1rem', lineHeight: 1.55 }}
            >
              Pronto! Sua senha foi trocada. Agora entre com seu e-mail e a
              senha nova que você acabou de criar.
            </div>
            <button
              type="button"
              className="btn btn-primary"
              style={{ width: '100%', minHeight: '48px' }}
              onClick={onVoltarLogin}
            >
              Entrar com a senha nova
            </button>
          </>
        ) : (
          <>
            <p style={{ fontSize: '1rem', lineHeight: 1.55, marginTop: 0 }}>
              Você chegou pelo link do seu e-mail. Agora crie uma senha nova,
              que você consiga lembrar, e toque no botão para salvar.
            </p>
            <form onSubmit={handleSubmit} className="form-grid">
              <CampoSenha
                id="nova-senha"
                rotulo="Senha nova"
                valor={novaSenha}
                aoMudar={setNovaSenha}
                autoComplete="new-password"
              />
              <CampoSenha
                id="nova-senha-confirmar"
                rotulo="Confirmar senha nova"
                valor={confirmarSenha}
                aoMudar={setConfirmarSenha}
                autoComplete="new-password"
              />
              <div className="field field-full" style={{ marginTop: '6px' }}>
                <button
                  type="submit"
                  className="btn btn-primary"
                  style={{ width: '100%', minHeight: '48px' }}
                  disabled={carregando}
                >
                  {carregando ? 'Aguarde...' : 'Salvar senha nova'}
                </button>
              </div>
            </form>
            <AjudaWhatsApp />
          </>
        )}
      </div>
    </section>
  );
}
