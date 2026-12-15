    // Assets hydrated from the server carry no dataUrl; keep their stored
    // path/mime instead of clobbering with a guessed .png. Starter assets use
    // bundled /src/... URLs, which are not data: URLs — skip the file write.
    const existing = qAssetPath.get(a.id) as { path: string; mime: string } | undefined;
    let relPath = existing?.path ?? path.join('assets', `${a.id}.png`);
    let mime = existing?.mime ?? 'image/png';
    if (a.dataUrl?.startsWith('data:')) {