import { cleanup, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApiClient } from '../../shared/api-client.ts';
import { jsonResponse, routeFetch } from '../../test/fake-api.ts';
import { renderInLanguage } from '../../test/render.tsx';
import { PairingSteps } from './PairingSteps.tsx';

afterEach(cleanup);

const DOWNLOAD = 'https://example.test/setup.exe';

function renderForm(status: number, onPaired = vi.fn()) {
  const { fetch, calls } = routeFetch({ 'POST /api/v1/agents/pair': () => jsonResponse(status) });
  renderInLanguage(
    <PairingSteps
      client={createApiClient(fetch)}
      paired={false}
      onPaired={onPaired}
      downloadUrl={DOWNLOAD}
      installerSigned={false}
    />,
  );
  return { onPaired, calls };
}

async function enterCode(code: string) {
  const user = userEvent.setup();
  await user.type(screen.getByLabelText('Pairing code'), code);
  await user.click(screen.getByRole('button', { name: 'Pair agent' }));
}

describe('PairingSteps', () => {
  it('is shown with the code field and the pair action when no agent is paired', () => {
    renderForm(200);
    expect(screen.getByLabelText('Pairing code')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Pair agent' })).toBeTruthy();
  });

  it('reports the agent paired once the API accepts the code', async () => {
    const { onPaired, calls } = renderForm(200);
    await enterCode('123456');
    await vi.waitFor(() => expect(onPaired).toHaveBeenCalledOnce());
    expect(calls[0]?.init.body).toBe('{"code":"123456"}');
  });

  it('sends the code without the space the agent window shows (PCF-02)', async () => {
    const { onPaired, calls } = renderForm(200);
    await enterCode('123 456');
    await vi.waitFor(() => expect(onPaired).toHaveBeenCalledOnce());
    expect(calls[0]?.init.body).toBe('{"code":"123456"}');
  });

  it('sends a text without six digits as typed, for the API to refuse', async () => {
    const { calls } = renderForm(400);
    await enterCode('12 34');
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]?.init.body).toBe('{"code":"12 34"}');
  });

  it('shows the invalid-code message for a 400 and does not pair', async () => {
    const { onPaired } = renderForm(400);
    await enterCode('000000');
    expect((await screen.findByRole('alert')).textContent).toBe('This code is invalid or has expired.');
    expect(onPaired).not.toHaveBeenCalled();
  });

  it('shows the too-many-attempts message for a 429', async () => {
    renderForm(429);
    await enterCode('000000');
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Too many attempts. Try again in a few minutes.',
    );
  });

  it('shows "Agent paired" in place of the form once the parent marks it paired', () => {
    renderInLanguage(
      <PairingSteps
        client={createApiClient()}
        paired
        onPaired={vi.fn()}
        downloadUrl={DOWNLOAD}
        installerSigned={false}
      />,
    );
    expect(screen.getByRole('status').textContent).toBe('Agent paired');
    expect(screen.queryByLabelText('Pairing code')).toBeNull();
  });

  it('shows the three steps in order, with the one download link and its note beside it (SHM-08)', () => {
    renderForm(200);
    const steps = screen.getAllByRole('listitem').map((item) => item.querySelector('h3')?.textContent);
    expect(steps).toEqual([
      'Download and install the agent',
      'Open the agent, accept the capture terms and read the code',
      'Type the code here',
    ]);
    const links = screen.getAllByRole('link', { name: 'Download the agent' });
    expect(links).toHaveLength(1);
    expect(links[0]?.getAttribute('href')).toBe(DOWNLOAD);
    const note = screen.getByText(/SmartScreen/u);
    expect(links[0]?.parentElement?.contains(note)).toBe(true);
  });

  it('drops the note when the installer is signed', () => {
    renderInLanguage(
      <PairingSteps
        client={createApiClient()}
        paired={false}
        onPaired={vi.fn()}
        downloadUrl={DOWNLOAD}
        installerSigned
      />,
    );
    expect(screen.queryByText(/SmartScreen/u)).toBeNull();
  });

  it('speaks Portuguese', () => {
    renderInLanguage(
      <PairingSteps
        client={createApiClient()}
        paired={false}
        onPaired={vi.fn()}
        downloadUrl={DOWNLOAD}
        installerSigned={false}
      />,
      ['pt-BR'],
    );
    expect(screen.getByRole('heading', { level: 2, name: 'Conecte o seu agente' })).toBeTruthy();
    expect(screen.getByRole('heading', { level: 3, name: 'Digite o código aqui' })).toBeTruthy();
    expect(screen.getByLabelText('Código de pareamento')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Parear agente' })).toBeTruthy();
  });

  it('keeps the typed code after a refused one', async () => {
    renderForm(400);
    await enterCode('123456');
    await screen.findByRole('alert');
    expect((screen.getByLabelText('Pairing code') as HTMLInputElement).value).toBe('123456');
  });
});
