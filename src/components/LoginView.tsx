import { useEffect, useState, type FormEvent } from 'react';
import { supabase } from '../services/supabase';
import {
  atualizarMinhaPreferenciaLocal,
  listarFisioterapeutas,
} from '../services/clinicaService';
import { SeletorLocal } from './SeletorLocal';
import type { TipoAtendimento } from '../types/clinica';
import {
  WHATSAPP_CLINICA_EXIBICAO,
  urlWhatsAppAjudaAcesso,
} from '../utils/contato';
import { traduzirErro } from '../utils/erros';
import { formatarWhatsApp, validarWhatsApp } from '../utils/whatsapp';
import { useRascunhoFormulario } from '../utils/rascunho';

export type ModoAcesso = 'login' | 'cadastro' | 'esqueci';
type TipoPerfilConta = 'paciente' | 'fisioterapeuta';

interface FisioterapeutaOpcao {
  id: string;
  nome_completo: string;
  crefito: string | null;
  telefone: string | null;
}

export function CampoSenha({
  id,
  rotulo,
  valor,
  aoMudar,
  autoComplete,
}: {
  id: string;
  rotulo: string;
  valor: string;
  aoMudar: (valor: string) => void;
  autoComplete: string;
}) {
  const [mostrar, setMostrar] = useState(false);
  return (
    <div className="field field-full">
      <label htmlFor={id}>{rotulo}</label>
      <div style={{ position: 'relative' }}>
        <input
          id={id}
          type={mostrar ? 'text' : 'password'}
          value={valor}
          onChange={(e) => aoMudar(e.target.value)}
          placeholder={rotulo}
          autoComplete={autoComplete}
          required
          style={{ width: '100%', paddingRight: '92px', boxSizing: 'border-box' }}
        />
        <button
          type="button"
          onClick={() => setMostrar((atual) => !atual)}
          aria-label={mostrar ? `Ocultar ${rotulo.toLowerCase()}` : `Mostrar ${rotulo.toLowerCase()}`}
          aria-pressed={mostrar}
          style={{
            position: 'absolute',
            right: '6px',
            top: '50%',
            transform: 'translateY(-50%)',
            minHeight: '44px',
            padding: '6px 10px',
            border: 'none',
            borderRadius: '8px',
            background: 'transparent',
            color: 'var(--primary, #0f62fe)',
            fontSize: '0.9rem',
            fontWeight: 600,
            cursor: 'pointer',
          }}
        >
          {mostrar ? 'Ocultar' : 'Mostrar'}
        </button>
      </div>
    </div>
  );
}

interface LoginViewProps {
  onAcessarPublico?: () => void;
  modoInicial?: ModoAcesso;
  tipoInicial?: TipoPerfilConta;
  fisioterapeutaInicialId?: string;
}

export function LoginView({
  onAcessarPublico,
  modoInicial = 'login',
  tipoInicial = 'paciente',
  fisioterapeutaInicialId = '',
}: LoginViewProps) {
  const [modo, setModo] = useState<ModoAcesso>(modoInicial);
  const [nomeCompleto, setNomeCompleto] = useState('');
  const [tipoPerfil, setTipoPerfil] = useState<TipoPerfilConta>(tipoInicial);
  const [fisioterapeutas, setFisioterapeutas] = useState<
    FisioterapeutaOpcao[]
  >([]);
  const [carregandoFisios, setCarregandoFisios] = useState(false);
  const [fisioterapeutaId, setFisioterapeutaId] = useState(fisioterapeutaInicialId);
  const [crefito, setCrefito] = useState('');
  const [telefone, setTelefone] = useState('');
  const [preferenciaLocal, setPreferenciaLocal] =
    useState<TipoAtendimento>('clinica');
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [confirmarSenha, setConfirmarSenha] = useState('');
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [avisoSucesso, setAvisoSucesso] = useState<string | null>(null);

  // Rascunho automático do cadastro de conta: nome, WhatsApp e e-mail
  // ficam guardados no aparelho se a pessoa sair para outro app.
  // A SENHA nunca entra no rascunho.
  const rascunhoCadastro = useRascunhoFormulario(
    'rascunho-cadastro-conta',
    modo === 'cadastro'
      ? {
          nomeCompleto,
          tipoPerfil,
          fisioterapeutaId,
          crefito,
          telefone,
          email,
          preferenciaLocal,
        }
      : {},
    (r) => {
      if (typeof r.nomeCompleto === 'string') setNomeCompleto(r.nomeCompleto);
      if (r.tipoPerfil === 'paciente' || r.tipoPerfil === 'fisioterapeuta')
        setTipoPerfil(r.tipoPerfil);
      if (typeof r.fisioterapeutaId === 'string' && r.fisioterapeutaId)
        setFisioterapeutaId(r.fisioterapeutaId);
      if (typeof r.crefito === 'string') setCrefito(r.crefito);
      if (typeof r.telefone === 'string') setTelefone(r.telefone);
      if (typeof r.email === 'string') setEmail(r.email);
      if (r.preferenciaLocal === 'domiciliar' || r.preferenciaLocal === 'clinica')
        setPreferenciaLocal(r.preferenciaLocal);
    },
  );

  function limparRascunhoCadastro() {
    rascunhoCadastro.limpar();
    setNomeCompleto('');
    setCrefito('');
    setTelefone('');
    setEmail('');
  }

  useEffect(() => {
    if (modo !== 'cadastro' || tipoPerfil !== 'paciente') return;

    let ativo = true;
    async function buscarFisioterapeutas() {
      setCarregandoFisios(true);
      // Via função estreita no banco (perfis não é legível por inteiro);
      // listarFisioterapeutas já tem reserva para a consulta direta.
      const lista = await listarFisioterapeutas();

      if (!ativo) return;
      const data = lista.map((fisio) => ({
        id: fisio.id,
        nome_completo: fisio.nome,
        crefito: fisio.crefito ?? null,
        telefone: fisio.telefone,
      }));
      setFisioterapeutas(data);
      if (
        fisioterapeutaInicialId &&
        data.some((f) => f.id === fisioterapeutaInicialId)
      ) {
        setFisioterapeutaId(fisioterapeutaInicialId);
      } else if (data.length === 1) {
        setFisioterapeutaId(data[0].id);
      }
      setCarregandoFisios(false);
    }

    void buscarFisioterapeutas();
    return () => {
      ativo = false;
    };
  }, [modo, tipoPerfil, fisioterapeutaInicialId]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!email.trim()) return;
    if (modo !== 'esqueci' && !senha) return;

    try {
      setCarregando(true);
      setErro(null);
      setAvisoSucesso(null);

      if (modo === 'esqueci') {
        const { error } = await supabase.auth.resetPasswordForEmail(
          email.trim(),
          { redirectTo: window.location.origin },
        );
        if (error) {
          setErro(traduzirErro(error, 'Não foi possível enviar o link agora.'));
          return;
        }
        // Mensagem igual exista ou não o cadastro, para não expor e-mails.
        setAvisoSucesso(
          'Pronto! Se este e-mail tiver cadastro, enviamos um link para criar uma senha nova. Abra seu e-mail, toque no link e siga as instruções. O link vale por pouco tempo. Se não achar, olhe também a caixa de spam ou lixo eletrônico.',
        );
        return;
      }

      if (modo === 'login') {
        const { error } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password: senha,
        });

        if (error) {
          setErro(traduzirErro(error, 'Não foi possível entrar agora.'));
        }
        return;
      }

      if (!nomeCompleto.trim()) {
        setErro('Informe o nome completo para criar a conta.');
        return;
      }

      if (tipoPerfil === 'fisioterapeuta' && !crefito.trim()) {
        setErro('Informe o CREFITO para criar a conta de fisioterapeuta.');
        return;
      }

      const erroWhatsApp = validarWhatsApp(telefone, {
        obrigatorio: tipoPerfil === 'fisioterapeuta',
      });
      if (erroWhatsApp) {
        setErro(erroWhatsApp);
        return;
      }

      if (senha.length < 6) {
        setErro('A senha deve ter pelo menos 6 caracteres.');
        return;
      }

      if (senha !== confirmarSenha) {
        setErro(
          'As senhas não conferem. Confira a senha e a confirmação e tente de novo.',
        );
        return;
      }

      const fisioSelecionada = fisioterapeutas.find(
        (f) => f.id === fisioterapeutaId,
      );

      const { data, error } = await supabase.auth.signUp({
        email: email.trim(),
        password: senha,
        options: {
          emailRedirectTo: window.location.origin,
          data: {
            nome_completo: nomeCompleto.trim(),
            tipo_perfil: tipoPerfil,
            crefito: tipoPerfil === 'fisioterapeuta' ? crefito.trim() : '',
            telefone: telefone.trim(),
            tipo_atendimento:
              tipoPerfil === 'paciente' ? preferenciaLocal : null,
            fisioterapeuta_id:
              tipoPerfil === 'paciente' ? fisioterapeutaId || null : null,
            fisioterapeuta_nome:
              tipoPerfil === 'paciente'
                ? fisioSelecionada?.nome_completo || null
                : null,
            fisioterapeuta_whatsapp:
              tipoPerfil === 'paciente'
                ? fisioSelecionada?.telefone || null
                : null,
          },
        },
      });

      if (error) {
        setErro(traduzirErro(error, 'Não foi possível criar a conta agora.'));
        return;
      }

      // Com confirmação de e-mail ligada, o Supabase não dá erro para
      // e-mail repetido: devolve usuário sem identidades.
      if (data.user && (data.user.identities?.length ?? 0) === 0) {
        setErro(
          'Este e-mail já tem cadastro. Faça login ou, se esqueceu a senha, toque em "Esqueci minha senha".',
        );
        setModo('login');
        return;
      }

      if (data.user) {
        await supabase.from('perfis').upsert({
          id: data.user.id,
          email: email.trim().toLowerCase(),
          nome_completo: nomeCompleto.trim(),
          tipo_perfil: tipoPerfil,
          crefito:
            tipoPerfil === 'fisioterapeuta' ? crefito.trim() || null : null,
          telefone: telefone.trim() || null,
          fisioterapeuta_id:
            tipoPerfil === 'paciente' ? fisioterapeutaId || null : null,
          // Fisio nasce pendente e só entra após aprovação do gestor;
          // o banco também força isso (trigger), aqui é explícito.
          status_aprovacao:
            tipoPerfil === 'fisioterapeuta' ? 'pendente' : 'aprovado',
        });

        if (tipoPerfil === 'paciente') {
          // Vínculo forte conta↔paciente: a função no banco cria o
          // registro em pacientes (ou liga num pré-cadastro de nome
          // exato ainda sem conta) e grava perfis.paciente_id.
          // Antes era um update por nome, que não criava registro e
          // podia mexer no cadastro de um homônimo.
          const { error: erroVinculo } = await supabase.rpc(
            'vincular_paciente_conta',
            {
              p_nome: nomeCompleto.trim(),
              p_telefone: telefone.trim() || null,
              p_fisioterapeuta_id: fisioSelecionada?.id ?? null,
              p_fisioterapeuta_nome:
                fisioSelecionada?.nome_completo ?? null,
              p_fisioterapeuta_whatsapp: fisioSelecionada?.telefone ?? null,
            },
          );
          if (erroVinculo) {
            // Conta já criada: não trava o cadastro. A reserva por nome
            // exato cobre até a equipe conferir o vínculo.
            console.error('Vínculo paciente não gravado:', erroVinculo.message);
          } else {
            // Preferência de local escolhida no cadastro (clínica ou
            // domicílio). Se não gravar agora, ele ajusta em Meu cadastro.
            try {
              await atualizarMinhaPreferenciaLocal(preferenciaLocal);
            } catch {
              console.error('Preferência de local não gravada no cadastro.');
            }
          }
        }
      }

      if (tipoPerfil === 'fisioterapeuta') {
        setAvisoSucesso(
          'Cadastro recebido! Você entra após a aprovação da Viver Melhor Fisioterapia.',
        );
        rascunhoCadastro.limpar();
        setModo('login');
        setSenha('');
        setConfirmarSenha('');
      } else if (!data.session) {
        setAvisoSucesso(
          'Conta criada com sucesso! Agora faça login com seu e-mail e sua senha.',
        );
        rascunhoCadastro.limpar();
        setModo('login');
        setSenha('');
        setConfirmarSenha('');
      }
    } catch (err) {
      setErro(traduzirErro(err, 'Falha inesperada ao processar a solicitação.'));
    } finally {
      setCarregando(false);
    }
  }

  return (
    <section
      style={{
        maxWidth: '420px',
        margin: '0 auto',
        paddingTop: '8px',
      }}
    >
      <h2 style={{ textAlign: 'center', marginBottom: '18px' }}>Acesso</h2>

      {avisoSucesso && (
        <div
          className="alert-success"
          role="status"
          style={{ textAlign: 'center' }}
        >
          {avisoSucesso}
        </div>
      )}

      {erro && (
        <div
          className="alert-error"
          role="alert"
          style={{ textAlign: 'center' }}
        >
          {erro}
        </div>
      )}

      <div
        className="card"
        style={{
          padding: '24px 20px',
          borderRadius: '16px',
        }}
      >
        {modo !== 'esqueci' && (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: '1fr 1fr',
            gap: '8px',
            marginBottom: '20px',
            padding: '4px',
            backgroundColor: 'var(--bg, #f1f5f9)',
            borderRadius: '10px',
          }}
        >
          <button
            type="button"
            className="btn"
            style={{
              width: '100%',
              margin: 0,
              fontWeight: modo === 'login' ? 600 : 400,
              backgroundColor:
                modo === 'login' ? '#ffffff' : 'transparent',
              color:
                modo === 'login'
                  ? 'var(--primary, #0f62fe)'
                  : 'var(--muted, #64748b)',
              border: 'none',
              boxShadow:
                modo === 'login' ? '0 1px 3px rgba(0, 0, 0, 0.1)' : 'none',
            }}
            onClick={() => {
              setModo('login');
              setErro(null);
            }}
          >
            Login
          </button>
          <button
            type="button"
            className="btn"
            style={{
              width: '100%',
              margin: 0,
              fontWeight: modo === 'cadastro' ? 600 : 400,
              backgroundColor:
                modo === 'cadastro' ? '#ffffff' : 'transparent',
              color:
                modo === 'cadastro'
                  ? 'var(--primary, #0f62fe)'
                  : 'var(--muted, #64748b)',
              border: 'none',
              boxShadow:
                modo === 'cadastro'
                  ? '0 1px 3px rgba(0, 0, 0, 0.1)'
                  : 'none',
            }}
            onClick={() => {
              setModo('cadastro');
              setErro(null);
              setAvisoSucesso(null);
            }}
          >
            Cadastro
          </button>
        </div>
        )}

        <h3
          style={{
            textAlign: 'center',
            marginBottom: '18px',
            fontSize: '1.15rem',
          }}
        >
          {modo === 'login'
            ? 'Bem-vindo'
            : modo === 'cadastro'
              ? 'Nova Conta'
              : 'Esqueci minha senha'}
        </h3>

        {modo === 'esqueci' && (
          <div
            style={{
              fontSize: '1rem',
              lineHeight: 1.55,
              marginBottom: '18px',
            }}
          >
            <p style={{ margin: '0 0 10px' }}>
              Não se preocupe, é simples:
            </p>
            <ol style={{ margin: 0, paddingLeft: '22px' }}>
              <li>Digite abaixo o e-mail que você usa para entrar.</li>
              <li>Toque no botão para receber o link.</li>
              <li>
                Abra seu e-mail, toque no link que enviamos e crie uma senha
                nova.
              </li>
            </ol>
          </div>
        )}

        <form onSubmit={handleSubmit} className="form-grid">
          {modo === 'cadastro' && rascunhoCadastro.restaurado && (
            <div className="field field-full">
              <div className="rascunho-aviso" role="status">
                <span>
                  Rascunho restaurado — continue de onde parou. Só a senha
                  precisa digitar de novo.
                </span>
                <button
                  type="button"
                  className="btn rascunho-limpar"
                  onClick={limparRascunhoCadastro}
                >
                  Limpar rascunho
                </button>
              </div>
            </div>
          )}
          {modo === 'cadastro' && (
            <>
              <div className="field field-full">
                <label htmlFor="cadastro-nome">Nome</label>
                <input
                  id="cadastro-nome"
                  type="text"
                  value={nomeCompleto}
                  onChange={(e) => setNomeCompleto(e.target.value)}
                  placeholder="Nome"
                  required
                />
              </div>

              <div className="field field-full">
                <label htmlFor="cadastro-perfil">Perfil</label>
                <select
                  id="cadastro-perfil"
                  value={tipoPerfil}
                  onChange={(e) =>
                    setTipoPerfil(e.target.value as TipoPerfilConta)
                  }
                >
                  <option value="paciente">Paciente</option>
                  <option value="fisioterapeuta">Fisioterapeuta</option>
                </select>
              </div>

              {tipoPerfil === 'paciente' && (
                <div className="field field-full">
                  <label htmlFor="cadastro-fisio">Fisioterapeuta</label>
                  {carregandoFisios ? (
                    <p style={{ margin: 0, fontSize: '0.88rem' }}>
                      Carregando...
                    </p>
                  ) : fisioterapeutas.length === 0 ? (
                    <p
                      style={{
                        margin: 0,
                        fontSize: '0.85rem',
                        color: 'var(--muted)',
                      }}
                    >
                      Indisponível
                    </p>
                  ) : (
                    <select
                      id="cadastro-fisio"
                      value={fisioterapeutaId}
                      onChange={(e) => setFisioterapeutaId(e.target.value)}
                    >
                      <option value="">Pendente</option>
                      {fisioterapeutas.map((fisio) => (
                        <option key={fisio.id} value={fisio.id}>
                          {fisio.nome_completo}
                          {fisio.crefito ? ` (${fisio.crefito})` : ''}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              )}

              {tipoPerfil === 'paciente' && (
                <SeletorLocal
                  idBase="cadastro-local"
                  rotulo="Onde você prefere ser atendido?"
                  valor={preferenciaLocal}
                  onChange={setPreferenciaLocal}
                />
              )}

              {tipoPerfil === 'fisioterapeuta' && (
                <p
                  className="field field-full"
                  style={{ margin: 0, fontSize: '0.86rem', color: 'var(--muted)' }}
                >
                  Cadastro de fisioterapeuta: você entra na plataforma após a
                  aprovação da equipe.
                </p>
              )}

              {tipoPerfil === 'fisioterapeuta' && (
                <div className="field field-full">
                  <label htmlFor="cadastro-crefito">CREFITO</label>
                  <input
                    id="cadastro-crefito"
                    type="text"
                    value={crefito}
                    onChange={(e) => setCrefito(e.target.value)}
                    placeholder="CREFITO"
                    required
                  />
                </div>
              )}

              <div className="field field-full">
                <label htmlFor="cadastro-telefone">WhatsApp</label>
                <input
                  id="cadastro-telefone"
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  value={telefone}
                  onChange={(e) => setTelefone(formatarWhatsApp(e.target.value))}
                  placeholder="(35) 9 9999-9999"
                  required={tipoPerfil === 'fisioterapeuta'}
                />
                <small style={{ color: 'var(--muted)', fontSize: '0.85rem' }}>
                  Digite o DDD e o número completo, com o 9 na frente.
                </small>
              </div>
            </>
          )}

          <div className="field field-full">
            <label htmlFor="login-email">E-mail</label>
            <input
              id="login-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="E-mail"
              required
            />
          </div>

          {modo !== 'esqueci' && (
          <CampoSenha
            id="login-senha"
            rotulo="Senha"
            valor={senha}
            aoMudar={setSenha}
            autoComplete={modo === 'login' ? 'current-password' : 'new-password'}
          />
          )}

          {modo === 'cadastro' && (
            <CampoSenha
              id="cadastro-confirmar-senha"
              rotulo="Confirmar senha"
              valor={confirmarSenha}
              aoMudar={setConfirmarSenha}
              autoComplete="new-password"
            />
          )}

          <div className="field field-full" style={{ marginTop: '6px' }}>
            <button
              type="submit"
              className="btn btn-primary"
              style={{ width: '100%' }}
              disabled={carregando}
            >
              {carregando
                ? 'Aguarde...'
                : modo === 'login'
                  ? 'Entrar'
                  : modo === 'cadastro'
                    ? 'Cadastrar'
                    : 'Enviar link para meu e-mail'}
            </button>
          </div>
        </form>

        {modo === 'login' && (
          <button
            type="button"
            onClick={() => {
              setModo('esqueci');
              setErro(null);
              setAvisoSucesso(null);
            }}
            style={{
              display: 'block',
              width: '100%',
              minHeight: '48px',
              marginTop: '10px',
              padding: '10px',
              border: 'none',
              background: 'transparent',
              color: 'var(--primary, #0f62fe)',
              fontSize: '1rem',
              fontWeight: 600,
              textDecoration: 'underline',
              cursor: 'pointer',
            }}
          >
            Esqueci minha senha
          </button>
        )}

        {modo === 'esqueci' && (
          <>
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
            <button
              type="button"
              onClick={() => {
                setModo('login');
                setErro(null);
                setAvisoSucesso(null);
              }}
              style={{
                display: 'block',
                width: '100%',
                minHeight: '48px',
                marginTop: '10px',
                padding: '10px',
                border: 'none',
                background: 'transparent',
                color: 'var(--primary, #0f62fe)',
                fontSize: '1rem',
                fontWeight: 600,
                textDecoration: 'underline',
                cursor: 'pointer',
              }}
            >
              Voltar para o login
            </button>
          </>
        )}

        {onAcessarPublico && (
          <div
            style={{
              marginTop: '16px',
              paddingTop: '14px',
              borderTop: '1px solid var(--border, #e2e8f0)',
              textAlign: 'center',
            }}
          >
            <button
              type="button"
              className="btn"
              style={{ width: '100%' }}
              onClick={onAcessarPublico}
            >
              Mural
            </button>
          </div>
        )}
      </div>
    </section>
  );
}