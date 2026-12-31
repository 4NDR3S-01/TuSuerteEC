'use client';

import type { ChangeEvent, FormEvent } from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, Check, Circle, Gift } from 'lucide-react';
import { useToast } from '../../hooks/use-toast';
import { getEcuadorianIdError } from '../../lib/validators/ecuador-id';
import { checkEmailExists, checkIdNumberExists, getEcuadorLocations, registerUser } from '../../lib/actions/auth';
import { passwordSignIn } from '../../lib/auth/password-sign-in';
import { REGISTER_STEPS, stepOfField } from '../../lib/auth/register-steps';
import { Field, Input, Notice, inputStyles } from '../ui/kit';
import { cn } from '../../lib/utils';
import { PasswordInput, TicketSubmit } from './auth-controls';
import { useStepHistory } from './use-step-history';

type FormState = {
  fullName: string;
  idNumber: string;
  phone: string;
  cityId: string;
  parishId: string;
  address: string;
  email: string;
  password: string;
  confirmPassword: string;
  acceptTerms: boolean;
};

type CityOption = { id: number; name: string; parishes: Array<{ id: number; name: string }> };

type Errors = Partial<Record<keyof FormState | 'form', string>>;

type RegisterFormProps = {
  referralCode?: string | null;
  /** Descuento de la primera compra por haber sido invitado */
  friendPercent?: number;
  redirectTo?: string;
};

const PHONE_PREFIX = '+593';
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function passwordChecks(password: string) {
  return [
    { ok: password.length >= 8, label: 'Al menos 8 caracteres' },
    { ok: /[A-Za-z]/.test(password), label: 'Una letra' },
    { ok: /\d/.test(password), label: 'Un número' },
  ];
}

const cleanId = (value: string) => value.replace(/\D/g, '').slice(0, 10);
const cleanPhone = (value: string) => value.replace(/\D/g, '').replace(/^0/, '').slice(0, 9);

const STEP_INTROS = [
  'Usamos estos datos para verificar tu identidad y entregarte el premio si ganas.',
  'Con tu dirección coordinamos la entrega de premios.',
  'Con este correo y esta contraseña entrarás a tu cuenta.',
];

export function RegisterForm({ referralCode, friendPercent = 0, redirectTo }: RegisterFormProps) {
  const router = useRouter();
  const { showToast } = useToast();
  const [form, setForm] = useState<FormState>({
    fullName: '',
    idNumber: '',
    phone: '',
    cityId: '',
    parishId: '',
    address: '',
    email: '',
    password: '',
    confirmPassword: '',
    acceptTerms: false,
  });
  const [errors, setErrors] = useState<Errors>({});
  const [cities, setCities] = useState<CityOption[]>([]);
  const [locationsFailed, setLocationsFailed] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const emailTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [ready, setReady] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const { step, direction, goTo, rewind } = useStepHistory('reg-step-title');

  useEffect(() => {
    // Lo que se escribió o se completó antes de hidratar: sin esto, React lo borraría
    const typed = new FormData(formRef.current);
    const text = (field: keyof FormState) => String(typed.get(field) ?? '');
    setForm((prev) => ({
      ...prev,
      fullName: text('fullName'),
      idNumber: cleanId(text('idNumber')),
      phone: cleanPhone(text('phone')),
      address: text('address'),
      email: text('email'),
      password: text('password'),
      confirmPassword: text('confirmPassword'),
    }));
    setReady(true);
  }, []);

  const loadCities = useCallback(() => {
    setLocationsFailed(false);
    getEcuadorLocations().then(setCities).catch(() => setLocationsFailed(true));
  }, []);
  useEffect(loadCities, [loadCities]);

  const parishes = useMemo(() => cities.find((city) => String(city.id) === form.cityId)?.parishes ?? [], [cities, form.cityId]);
  const checks = passwordChecks(form.password);

  const setField = <K extends keyof FormState>(field: K, value: FormState[K]) => {
    setForm((prev) => ({ ...prev, [field]: value }));
    setErrors((prev) => ({ ...prev, [field]: undefined, form: undefined }));
  };

  const onIdNumber = (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.target;
    const value = cleanId(input.value);
    setField('idNumber', value);
    if (value.length === 10) {
      const formatError = getEcuadorianIdError(value);
      if (formatError) {
        setErrors((prev) => ({ ...prev, idNumber: formatError }));
      } else {
        // Es solo un aviso temprano: si falla, el servidor lo comprueba al crear la cuenta
        checkIdNumberExists(value).then((exists) => {
          if (exists && input.value === value) setErrors((prev) => ({ ...prev, idNumber: 'Esta cédula ya tiene una cuenta. Inicia sesión o recupera tu contraseña.' }));
        }).catch(() => {});
      }
    }
  };

  const onEmail = (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.target;
    const { value } = input;
    setField('email', value);
    if (emailTimer.current) clearTimeout(emailTimer.current);
    if (EMAIL_PATTERN.test(value.trim())) {
      emailTimer.current = setTimeout(() => {
        checkEmailExists(value).then((exists) => {
          if (exists && input.value === value) setErrors((prev) => ({ ...prev, email: 'Este correo ya tiene una cuenta. Inicia sesión o recupera tu contraseña.' }));
        }).catch(() => {});
      }, 500);
    }
  };

  const validate = (): Errors => {
    const next: Errors = {};
    if (form.fullName.trim().split(/\s+/).length < 2) next.fullName = 'Escribe tu nombre y apellido, como en tu cédula.';
    const idError = form.idNumber.length === 10 ? getEcuadorianIdError(form.idNumber) : 'La cédula tiene 10 dígitos.';
    if (idError) next.idNumber = idError;
    if (form.phone.length !== 9) next.phone = 'Ingresa los 9 dígitos de tu celular (sin el 0 inicial).';
    if (!form.cityId) next.cityId = 'Selecciona tu ciudad.';
    if (!form.parishId) next.parishId = 'Selecciona tu parroquia.';
    if (!form.address.trim()) next.address = 'Ingresa tu dirección para la entrega de premios.';
    if (!EMAIL_PATTERN.test(form.email.trim())) next.email = 'Ingresa un correo válido.';
    if (!checks.every((check) => check.ok)) next.password = 'La contraseña no cumple los requisitos.';
    if (form.password !== form.confirmPassword) next.confirmPassword = 'Las contraseñas no coinciden.';
    if (!form.acceptTerms) next.acceptTerms = 'Debes aceptar para crear tu cuenta.';
    // Conservar los errores de duplicado detectados al escribir
    if (errors.email && !next.email) next.email = errors.email;
    if (errors.idNumber && !next.idNumber) next.idNumber = errors.idNumber;
    return next;
  };

  /** Lleva al paso del campo y lo enfoca */
  const goToField = (field: string) => goTo(stepOfField(field), `reg-${field}`);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;
    const last = step === REGISTER_STEPS.length - 1;
    const found = validate();
    // «Continuar» solo revisa su paso; «Crear cuenta», todos
    const checked = last ? REGISTER_STEPS.flatMap(({ fields }) => fields) : REGISTER_STEPS[step].fields;
    const wrong = checked.filter((field) => found[field as keyof Errors]);
    setErrors((prev) => ({ ...prev, form: undefined, ...Object.fromEntries(checked.map((field) => [field, found[field as keyof Errors]])) }));
    if (wrong.length > 0) return goToField(wrong[0]);
    if (!last) return goTo(step + 1);

    setSubmitting(true);
    const result = await registerUser({
      fullName: form.fullName,
      idNumber: form.idNumber,
      phoneNumber: `${PHONE_PREFIX}${form.phone}`,
      cityId: Number(form.cityId),
      parishId: Number(form.parishId),
      address: form.address,
      email: form.email,
      password: form.password,
      acceptTerms: form.acceptTerms,
      referralCode: referralCode ?? null,
    }).catch(() => ({ success: false, error: 'No pudimos crear tu cuenta. Intenta nuevamente.', field: undefined }));

    if (!result.success) {
      const field = result.field;
      setErrors({ [field ?? 'form']: result.error });
      setSubmitting(false);
      if (field) goToField(field);
      return;
    }

    // Iniciar sesión directamente para no hacer que la persona escriba sus datos otra vez
    const login = await passwordSignIn(form.email, form.password);
    // Los pasos no quedan en el historial: «Atrás» sale del registro
    await rewind();
    if (!login || login.error) {
      router.replace('/iniciar-sesion?reason=registered');
      return;
    }

    showToast({ type: 'success', description: 'Tu cuenta está lista. ¡Bienvenido a TuSuerte!' });
    router.replace(redirectTo ?? '/app');
    router.refresh();
  };

  const fieldProps = (field: keyof FormState) => ({
    id: `reg-${field}`,
    name: field,
    'aria-invalid': errors[field] ? true : undefined,
    'aria-describedby': errors[field] ? `reg-${field}-error` : undefined,
  });

  const stepProps = (index: number) => ({ hidden: step !== index, className: 'auth-step', 'aria-labelledby': 'reg-step-title' });

  return (
    <form ref={formRef} onSubmit={handleSubmit} method="post" noValidate className="auth-fields" data-direction={direction}>
      {referralCode && step === 0 && (
        <Notice tone="success" icon={Gift}>
          Te invitó un amigo con el código <strong>{referralCode}</strong>.{friendPercent > 0 && ` Tienes ${friendPercent} % de descuento en tu primera compra.`}
        </Notice>
      )}

      <div className="auth-progress">
        {REGISTER_STEPS.map(({ key, label }, index) =>
          index === step ? (
            <h2 key={key} id="reg-step-title" tabIndex={-1}>
              <span className="auth-progress-count">Paso {step + 1} de {REGISTER_STEPS.length}</span> {label}
            </h2>
          ) : (
            <span key={key} data-done={index < step || undefined} aria-hidden>
              {index < step ? <Check /> : <span className="ticket-number">{index + 1}</span>}
            </span>
          ),
        )}
      </div>

      <fieldset {...stepProps(0)}>
        <p>{STEP_INTROS[0]}</p>
        <Field label="Nombre completo" htmlFor="reg-fullName" error={errors.fullName} required>
          <Input {...fieldProps('fullName')} autoComplete="name" value={form.fullName} onChange={(e) => setField('fullName', e.target.value)} maxLength={120} />
        </Field>
        <div className="auth-pair">
          <Field label="Cédula" htmlFor="reg-idNumber" error={errors.idNumber} hint="10 dígitos" required>
            <Input {...fieldProps('idNumber')} inputMode="numeric" value={form.idNumber} onChange={onIdNumber} />
          </Field>
          <Field label="Celular" htmlFor="reg-phone" error={errors.phone} hint="Te contactaremos aquí si ganas" required>
            <div className="auth-phone">
              <span>{PHONE_PREFIX}</span>
              <Input
                {...fieldProps('phone')}
                inputMode="numeric"
                autoComplete="tel-national"
                value={form.phone}
                onChange={(e) => setField('phone', cleanPhone(e.target.value))}
                placeholder="991234567"
              />
            </div>
          </Field>
        </div>
      </fieldset>

      <fieldset {...stepProps(1)}>
        <p>{STEP_INTROS[1]}</p>
        {locationsFailed && (
          <Notice tone="warning" title="No se pudieron cargar las ciudades">
            <button type="button" onClick={loadCities} className="inline-flex min-h-11 items-center font-bold underline underline-offset-4">Cargar las ciudades</button>
          </Notice>
        )}
        <div className="auth-pair">
          <Field label="Ciudad" htmlFor="reg-cityId" error={errors.cityId} required>
            <select
              {...fieldProps('cityId')}
              className={inputStyles}
              value={form.cityId}
              onChange={(e) => {
                setField('cityId', e.target.value);
                setField('parishId', '');
              }}
            >
              <option value="">Selecciona</option>
              {cities.map((city) => (
                <option key={city.id} value={city.id}>{city.name}</option>
              ))}
            </select>
          </Field>
          <Field label="Parroquia" htmlFor="reg-parishId" error={errors.parishId} required>
            <select {...fieldProps('parishId')} className={inputStyles} value={form.parishId} onChange={(e) => setField('parishId', e.target.value)} disabled={!form.cityId}>
              <option value="">{form.cityId ? 'Selecciona' : 'Primero elige la ciudad'}</option>
              {parishes.map((parish) => (
                <option key={parish.id} value={parish.id}>{parish.name}</option>
              ))}
            </select>
          </Field>
        </div>
        <Field label="Dirección" htmlFor="reg-address" error={errors.address} required>
          <Input {...fieldProps('address')} autoComplete="street-address" value={form.address} onChange={(e) => setField('address', e.target.value)} maxLength={250} />
        </Field>
      </fieldset>

      <fieldset {...stepProps(2)}>
        <p>{STEP_INTROS[2]}</p>
        <Field label="Correo electrónico" htmlFor="reg-email" error={errors.email} required>
          <Input {...fieldProps('email')} type="email" autoComplete="email" value={form.email} onChange={onEmail} />
        </Field>
        <div className="space-y-3">
          <Field label="Contraseña" htmlFor="reg-password" error={errors.password} required>
            <PasswordInput {...fieldProps('password')} shown={showPassword} onShownChange={setShowPassword} autoComplete="new-password" value={form.password} onChange={(e) => setField('password', e.target.value)} maxLength={128} />
          </Field>
          <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm" aria-label="Requisitos de la contraseña">
            {checks.map((check) => (
              <li key={check.label} className={cn('inline-flex items-center gap-1.5', check.ok && 'font-semibold text-[color:var(--success)]')}>
                {check.ok ? <Check className="size-4" aria-hidden /> : <Circle className="size-2" aria-hidden />} {check.label}
              </li>
            ))}
          </ul>
        </div>
        <Field label="Confirmar contraseña" htmlFor="reg-confirmPassword" error={errors.confirmPassword} required>
          <Input
            {...fieldProps('confirmPassword')}
            type={showPassword ? 'text' : 'password'}
            autoComplete="new-password"
            value={form.confirmPassword}
            onChange={(e) => setField('confirmPassword', e.target.value)}
          />
        </Field>
        <div className="space-y-1.5">
          <label htmlFor="reg-acceptTerms" className="auth-terms">
            <input {...fieldProps('acceptTerms')} type="checkbox" checked={form.acceptTerms} onChange={(e) => setField('acceptTerms', e.target.checked)} />
            <span>
              Declaro que soy mayor de 18 años y acepto los{' '}
              <Link href="/terminos" target="_blank">términos y condiciones</Link>, las{' '}
              <Link href="/bases" target="_blank">bases de los sorteos</Link> y la{' '}
              <Link href="/privacidad" target="_blank">política de privacidad</Link>.
            </span>
          </label>
          {errors.acceptTerms && (
            <p id="reg-acceptTerms-error" role="alert" className="font-medium text-[color:var(--danger)]">{errors.acceptTerms}</p>
          )}
        </div>
      </fieldset>

      {errors.form && <Notice tone="danger">{errors.form}</Notice>}
      <TicketSubmit label={step < REGISTER_STEPS.length - 1 ? 'Continuar' : 'Crear cuenta'} busyLabel="Creando tu cuenta…" busy={submitting} ready={ready} />

      <div className="auth-links">
        {step > 0 && (
          <button type="button" onClick={() => goTo(step - 1)} disabled={submitting}>
            <ArrowLeft aria-hidden /> Volver
          </button>
        )}
        <p>
          ¿Ya tienes cuenta?{' '}
          <Link href={redirectTo ? `/iniciar-sesion?redirectTo=${encodeURIComponent(redirectTo)}` : '/iniciar-sesion'}>Inicia sesión</Link>
        </p>
      </div>
    </form>
  );
}
