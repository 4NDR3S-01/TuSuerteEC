'use client';

import { signOut } from 'next-auth/react';
import { Button } from '../ui/kit';

export function SignOutButton() {
  return <Button variant="secondary" onClick={() => void signOut({ redirectTo: '/' })}>Cerrar sesión</Button>;
}
