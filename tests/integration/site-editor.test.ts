import { beforeEach, describe, expect, it } from 'vitest';
import { actAs, createPaymentMethod, createRaffle, createUser, prisma, resetDatabase } from './helpers';
import { setRaffleStatus } from '../../src/lib/actions/admin';
import { discardSiteDraft, publishSite, restoreSiteVersion, saveSiteDraft } from '../../src/lib/actions/site';
import { defaultContent, type LegalContent } from '../../src/lib/site/documents';
import { currentVersion, loadEditor, versionAt } from '../../src/lib/site/store';

type Person = { id: string; email: string; role: string };
let admin: Person;
beforeEach(async () => {
  await resetDatabase();
  await createPaymentMethod();
  admin = await createUser('admin');
  actAs(admin);
});

const terms = defaultContent('terminos');
const withIntro = (intro: string): LegalContent => ({ ...terms, intro });
const save = async (content: unknown, state?: string) => saveSiteDraft('terminos', state ?? (await loadEditor('terminos')).state, content);
const publish = async () => publishSite('terminos', (await loadEditor('terminos')).state);

describe('editor del sitio', () => {
  it('guardar no publica; publicar sí, y conserva el texto original como primera versión', async () => {
    const saved = await save(withIntro('Texto nuevo'));
    expect(saved).toMatchObject({ success: true, editor: { hasDraft: true, changes: [{ label: 'Introducción', after: 'Texto nuevo' }] } });
    expect((await currentVersion('terminos')).content.intro).toBe(terms.intro);

    expect((await publish()).success).toBe(true);
    expect(await currentVersion('terminos')).toMatchObject({ number: 2, content: { intro: 'Texto nuevo' } });
    expect(await prisma.site_drafts.count()).toBe(0);
    const [first] = await prisma.site_versions.findMany({ orderBy: { number: 'asc' } });
    expect(first).toMatchObject({ number: 1, published_by: null, content: { intro: terms.intro } });
    expect(await prisma.audit_logs.count({ where: { action: 'site.publish' } })).toBe(1);
    expect(await publish()).toMatchObject({ success: false, error: 'No hay cambios que publicar.' });
  });

  it('dos personas a la vez: la segunda recibe un aviso y no pisa a la primera', async () => {
    const { state } = await loadEditor('terminos');
    const results = await Promise.all(['A', 'B', 'C'].map((text) => save(withIntro(text), state)));
    expect(results.filter((result) => result.success)).toHaveLength(1);
    expect(results.find((result) => !result.success)).toMatchObject({ error: expect.stringMatching(/Otra persona cambió/) });
    // Tampoco publica quien vio un borrador anterior
    const old = (await loadEditor('terminos')).state;
    await save(withIntro('D'));
    expect((await publishSite('terminos', old)).success).toBe(false);
    const twice = (await loadEditor('terminos')).state;
    const published = await Promise.all([publishSite('terminos', twice), publishSite('terminos', twice)]);
    expect(published.filter((result) => result.success)).toHaveLength(1);
    expect(await prisma.site_versions.count()).toBe(2);
  });

  it('un borrador incompleto se guarda pero no se publica', async () => {
    expect(await save(withIntro(''))).toMatchObject({ success: true, editor: { problems: ['Introducción: está vacío.'] } });
    expect((await publish()).success).toBe(false);
    expect(await prisma.site_versions.count()).toBe(0);
  });

  it('se vuelve a una versión anterior, se descarta, y volver al texto publicado no deja borrador', async () => {
    await save(withIntro('Dos'));
    await publish();
    await save(withIntro('Tres'));
    expect(await restoreSiteVersion('terminos', (await loadEditor('terminos')).state, 1)).toMatchObject({ success: true, editor: { content: { intro: terms.intro }, hasDraft: true } });
    expect((await discardSiteDraft('terminos', (await loadEditor('terminos')).state)).success).toBe(true);
    expect((await loadEditor('terminos')).content).toMatchObject({ intro: 'Dos' });
    await save(withIntro('Otra'));
    expect(await save(withIntro('Dos'))).toMatchObject({ success: true, editor: { hasDraft: false, state: 'v2' } });
    expect((await restoreSiteVersion('terminos', 'v2', 99)).success).toBe(false);
  });

  it('solo administración, y solo páginas que existen', async () => {
    expect((await saveSiteDraft('__proto__', 'v0', {})).success).toBe(false);
    for (const role of ['staff', 'participant'] as const) {
      actAs(await createUser(role));
      expect((await save(withIntro('Malo'))).success).toBe(false);
      expect((await publish()).success).toBe(false);
    }
    expect(await prisma.site_drafts.count()).toBe(0);
  });

  it('las versiones publicadas no se cambian ni se borran', async () => {
    await save(withIntro('Dos'));
    await publish();
    await expect(prisma.site_versions.updateMany({ data: { content: {} } })).rejects.toThrow(/no se modifican/);
    await expect(prisma.site_versions.deleteMany()).rejects.toThrow(/no se modifican/);
  });

  it('cada sorteo conserva las bases que había al publicarlo', async () => {
    const raffle = await createRaffle({ status: 'draft', min_tickets: 5, min_amount_cents: 1000, draw_date: new Date(Date.now() + 10 * 86_400_000) });
    expect((await prisma.raffles.findUniqueOrThrow({ where: { id: raffle.id } })).published_at).toBeNull();
    const result = await setRaffleStatus(raffle.id, 'active');
    expect(result.error).toBeFalsy();
    const { published_at } = await prisma.raffles.findUniqueOrThrow({ where: { id: raffle.id } });
    expect(published_at).not.toBeNull();

    const rules = defaultContent('bases');
    await saveSiteDraft('bases', 'v0', { ...rules, intro: 'Bases nuevas' });
    expect((await publishSite('bases', (await loadEditor('bases')).state)).success).toBe(true);
    expect((await versionAt('bases', published_at!)).content.intro).toBe(rules.intro);
    expect((await versionAt('bases', new Date())).content.intro).toBe('Bases nuevas');
    expect((await versionAt('bases', new Date(0))).number).toBe(1);
  });
});
