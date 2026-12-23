import { redirect } from 'next/navigation';

export default function NewRafflePage() {
  redirect('/administrador/sorteos?crear=true');
}
