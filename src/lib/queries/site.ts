import 'server-only';

import { cache } from 'react';
import { getContactSettings, getOrganizerSettings } from '../settings';

/** Datos del negocio para las páginas: una sola consulta por visita aunque los usen varios componentes */
export const loadContact = cache(getContactSettings);
export const loadOrganizer = cache(getOrganizerSettings);
