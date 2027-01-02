  async pages(chapterId) {
    const chapterUrl = absolute(chapterId, base);

    if (
      !chapterUrl ||
      !chapterUrl.startsWith(`${base}/`) ||
      !/reader+r?\.php/i.test(new URL(chapterUrl).pathname)
    ) {
      throw new Error('Invalid AGCScanlation chapter URL');
    }

    const chapter = new URL(chapterUrl);
    const mangaSlug = chapter.searchParams.get('nome') || '';
    const chapterNumber = chapter.searchParams.get('numcap') || '';

    if (
      !/^[a-z0-9_-]+$/i.test(mangaSlug) ||
      !/^[0-9]+(?:\.[0-9]+)?$/.test(chapterNumber)
    ) {
      throw new Error('Invalid AGCScanlation manga or chapter identifier');
    }

    // AGC mobile reader exposes the total page count in .maxpag.
    const mobileUrl = new URL('/mob/reader.php', base);

    for (const key of ['nome', 'numcap', 'nomecompleto']) {
      const value = chapter.searchParams.get(key);

      if (value !== null) {
        mobileUrl.searchParams.set(key, value);
      }
    }

    const { html, url } = await getPage(mobileUrl.href, {
      ...headers,
      referer: chapterUrl
    });

    const $ = parse(html);

    const pageCount = Number.parseInt(
      clean($('.maxpag').first().text()),
      10
    );

    const pageSlug =
      clean($('#nomemanga').attr('class')) || mangaSlug;

    const pageChapter =
      clean($('.numcap').first().text()) || chapterNumber;

    if (
      Number.isInteger(pageCount) &&
      pageCount > 0 &&
      pageCount <= 500 &&
      /^[a-z0-9_-]+$/i.test(pageSlug) &&
      /^[0-9]+(?:\.[0-9]+)?$/.test(pageChapter)
    ) {
      return Array.from(
        { length: pageCount },
        (_, index) =>
          absolute(
            `../${pageSlug}/cap.${pageChapter}/${index + 1}.jpg`,
            url
          )
      );
    }

    throw new Error(
      'AGCScanlation mobile reader did not expose a valid page count.'
    );
  }
