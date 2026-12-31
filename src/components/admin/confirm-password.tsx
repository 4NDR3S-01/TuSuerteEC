import { Field, Input } from '../ui/kit';

/** Campo para volver a escribir la contraseña antes de un cambio delicado */
export function ConfirmPassword({ id, value, onChange }: { id: string; value: string; onChange: (value: string) => void }) {
  return (
    <Field label="Tu contraseña" htmlFor={id} hint="La pedimos otra vez para confirmar que eres tú." required>
      <Input id={id} type="password" value={value} onChange={(event) => onChange(event.target.value)} autoComplete="current-password" maxLength={200} />
    </Field>
  );
}
