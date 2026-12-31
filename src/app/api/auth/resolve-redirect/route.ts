import { NextResponse } from 'next/server';
import { getAccountHolder } from '../../../../lib/auth/get-user';
import { SUSPENDED_PATH } from '../../../../lib/auth/suspension';

function resolvePathFromRole(role: string | undefined) {
  switch (role) {
    case 'admin':
      return '/administrador';
    case 'staff':
      return '/staff';
    default:
      return '/app';
  }
}

export async function GET() {
  try {
    const user = await getAccountHolder();

    if (!user) {
      return NextResponse.json({ path: '/iniciar-sesion' }, { status: 401 });
    }

    const path = user.suspension ? SUSPENDED_PATH : resolvePathFromRole(user.role);
    return NextResponse.json({ path, role: user.role });
  } catch (error) {
    console.error('Error resolving redirect path:', error);
    return NextResponse.json({ path: '/app' }, { status: 500 });
  }
}
