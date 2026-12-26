function buildSearchIndex() {

  const ss = SpreadsheetApp.openById(
    CONFIG.SPREADSHEET_ID
  );

  const source = ss.getSheetByName(
    CONFIG.SOURCE_SHEET
  );

  if (!source) {
    throw new Error(
      'Sheet not found: ' + CONFIG.SOURCE_SHEET
    );
  }


  /**********************************************************
   * SETTINGS
   **********************************************************/

  const SOURCE_COLUMNS = 23; // A:W

  const COL_SEARCH_TEXT = 24; // X
  const COL_SEARCH_THAI = 25; // Y

  const WEBSITE_SHEET_NAME = 'website_data';

  /*
   * Maximum NEW Gemini formulas added per run.
   *
   * Existing Thai values in Y are NEVER replaced.
   * Existing Gemini formulas in Y are NEVER replaced.
   *
   * Keep this reasonably low to avoid Gemini calculation limits.
   */
  const MAX_NEW_GEMINI_FORMULAS_PER_RUN = 100;


  const GEMINI_PROMPT =
    'Translate this SearchText into concise Thai product search keywords for foodservice and hospitality. ' +
    'Keep model numbers, brand names, dimensions, voltages, wattages, capacities, GN sizes, and technical abbreviations unchanged. ' +
    'Return Thai search keywords only. Do not explain.';


  /*
   * If website_data breaks, preserve existing search_index
   * values for these columns.
   */
  const WEBSITE_FALLBACK_PROTECTED_HEADERS = [
    'url',
    'link image',
    'title',
    'Features and Specifications',
    'Main Category',
    'Sub Category'
  ];


  /**********************************************************
   * HEADERS
   **********************************************************/

  const headers = [

    'GoodID',                              // A
    'GoodCode',                            // B
    'GoodName1',                           // C
    'ราคาสินค้า',                          // D
    'ยี่ห้อ',                              // E
    'Product Type',                        // F
    'Power Type',                          // G
    'Category1',                           // H
    'Category2',                           // I
    'Total Stock',                         // J
    'จำนวนสินค้ากำลังเข้าทั้งหมด',          // K
    'url',                                 // L
    'link image',                          // M
    'title',                               // N
    'Features and Specifications',         // O
    'Main Category',                       // P
    'Sub Category',                        // Q
    'Stock NI',                            // R
    'Stock SH',                            // S
    'Stock PK',                            // T
    'Stock SM',                            // U
    'Stock 04',                            // V
    'Now',                                 // W
    'SearchText',                          // X
    'SearchText_Thai'                      // Y

  ];


  /**********************************************************
   * HELPERS
   **********************************************************/

  function clean(value) {

    if (
      value === null ||
      value === undefined
    ) {
      return '';
    }

    return String(value).trim();

  }


  function normalizeSearch(value) {

    return clean(value)
      .normalize('NFKC')
      .toLowerCase()
      .replace(/\s+/g, ' ')
      .trim();

  }


  function normalizeHeader(value) {

    return clean(value)
      .normalize('NFKC')
      .toLowerCase()
      .replace(/\s+/g, ' ')
      .trim();

  }


  function isValidImportedValue(value) {

    const text = clean(value);

    if (!text) {
      return false;
    }

    if (text.charAt(0) === '#') {
      return false;
    }

    return true;

  }


  function buildSearchText(row) {

    return normalizeSearch(

      [
        row[1],   // B GoodCode
        row[2],   // C GoodName1
        row[4],   // E Brand
        row[5],   // F Product Type
        row[6],   // G Power Type
        row[7],   // H Category1
        row[8],   // I Category2
        row[13],  // N title
        row[14],  // O Features
        row[15],  // P Main Category
        row[16]   // Q Sub Category
      ].join(' ')

    );

  }


  function buildGeminiFormula(rowNumber) {

    const safePrompt =
      GEMINI_PROMPT.replace(/"/g, '""');

    return (
      '=GEMINI("' +
      safePrompt +
      '",X' +
      rowNumber +
      ')'
    );

  }


  /**********************************************************
   * CHECK website_data IMPORT HEALTH
   **********************************************************/

  const brokenWebsiteHeaders =
    new Set();


  const websiteSheet =
    ss.getSheetByName(
      WEBSITE_SHEET_NAME
    );


  if (!websiteSheet) {

    WEBSITE_FALLBACK_PROTECTED_HEADERS.forEach(
      header => {

        brokenWebsiteHeaders.add(
          normalizeHeader(header)
        );

      }
    );

    Logger.log(
      'WARNING: website_data sheet not found.'
    );

  } else {

    const websiteLastColumn =
      websiteSheet.getLastColumn();

    const websiteLastRow =
      websiteSheet.getLastRow();


    if (
      websiteLastColumn < 1 ||
      websiteLastRow < 2
    ) {

      WEBSITE_FALLBACK_PROTECTED_HEADERS.forEach(
        header => {

          brokenWebsiteHeaders.add(
            normalizeHeader(header)
          );

        }
      );

      Logger.log(
        'WARNING: website_data has no imported data.'
      );

    } else {

      const websiteHeaders =
        websiteSheet
          .getRange(
            1,
            1,
            1,
            websiteLastColumn
          )
          .getDisplayValues()[0];


      const websiteData =
        websiteSheet
          .getRange(
            2,
            1,
            websiteLastRow - 1,
            websiteLastColumn
          )
          .getDisplayValues();


      let totalHealthyColumns = 0;


      for (
        let c = 0;
        c < websiteLastColumn;
        c++
      ) {

        const header =
          normalizeHeader(
            websiteHeaders[c]
          );


        if (!header) {
          continue;
        }


        let columnHasData = false;


        for (
          let r = 0;
          r < websiteData.length;
          r++
        ) {

          if (
            isValidImportedValue(
              websiteData[r][c]
            )
          ) {

            columnHasData = true;
            break;

          }

        }


        if (columnHasData) {

          totalHealthyColumns++;

        } else {

          brokenWebsiteHeaders.add(
            header
          );

          Logger.log(
            'WARNING: website_data column "' +
            websiteHeaders[c] +
            '" is empty.'
          );

        }

      }


      if (totalHealthyColumns === 0) {

        WEBSITE_FALLBACK_PROTECTED_HEADERS.forEach(
          header => {

            brokenWebsiteHeaders.add(
              normalizeHeader(header)
            );

          }
        );

      }

    }

  }


  /**********************************************************
   * BUILD PROTECTED COLUMN LIST
   **********************************************************/

  const protectedSourceColumnIndexes =
    new Set();


  for (
    let c = 0;
    c < SOURCE_COLUMNS;
    c++
  ) {

    const header =
      normalizeHeader(
        headers[c]
      );


    if (
      brokenWebsiteHeaders.has(
        header
      )
    ) {

      protectedSourceColumnIndexes.add(
        c
      );

    }

  }


  if (
    brokenWebsiteHeaders.size > 0
  ) {

    WEBSITE_FALLBACK_PROTECTED_HEADERS.forEach(
      protectedHeader => {

        const wanted =
          normalizeHeader(
            protectedHeader
          );


        for (
          let c = 0;
          c < SOURCE_COLUMNS;
          c++
        ) {

          if (
            normalizeHeader(
              headers[c]
            ) === wanted
          ) {

            protectedSourceColumnIndexes.add(
              c
            );

          }

        }

      }
    );

  }


  /**********************************************************
   * READ winspeed_data A:W
   **********************************************************/

  const sourceLastRow =
    source.getLastRow();


  if (
    sourceLastRow < 2
  ) {

    throw new Error(
      'No product data found.'
    );

  }


  const sourceData =
    source
      .getRange(
        2,
        1,
        sourceLastRow - 1,
        SOURCE_COLUMNS
      )
      .getValues();


  /**********************************************************
   * BUILD SOURCE MAP
   *
   * GoodID -> source A:W
   **********************************************************/

  const sourceMap =
    new Map();

  const sourceOrder =
    [];


  let blankGoodIdCount = 0;
  let duplicateGoodIdCount = 0;


  for (
    let i = 0;
    i < sourceData.length;
    i++
  ) {

    const row =
      sourceData[i];


    const goodId =
      clean(
        row[0]
      );


    if (!goodId) {

      blankGoodIdCount++;
      continue;

    }


    if (
      sourceMap.has(
        goodId
      )
    ) {

      duplicateGoodIdCount++;

    } else {

      sourceOrder.push(
        goodId
      );

    }


    /*
     * If a duplicate ever exists, latest source occurrence wins.
     */
    sourceMap.set(
      goodId,
      row
    );

  }


  /**********************************************************
   * GET / CREATE search_index
   **********************************************************/

  let index =
    ss.getSheetByName(
      CONFIG.SEARCH_SHEET
    );


  if (!index) {

    index =
      ss.insertSheet(
        CONFIG.SEARCH_SHEET
      );

  }


  /**********************************************************
   * WRITE HEADER ONLY
   *
   * Column A data below row 1 is NEVER overwritten.
   **********************************************************/

  index
    .getRange(
      1,
      1,
      1,
      25
    )
    .setValues([
      headers
    ]);


  /**********************************************************
   * READ EXISTING search_index
   **********************************************************/

  const indexLastRow =
    index.getLastRow();


  let existingData =
    [];


  if (
    indexLastRow >= 2
  ) {

    existingData =
      index
        .getRange(
          2,
          1,
          indexLastRow - 1,
          25
        )
        .getValues();

  }


  /**********************************************************
   * EXISTING GoodID MAP
   *
   * IMPORTANT:
   *
   * GoodID -> existing physical row number.
   *
   * We NEVER move this row.
   **********************************************************/

  const existingMap =
    new Map();


  let existingDuplicateCount = 0;


  for (
    let i = 0;
    i < existingData.length;
    i++
  ) {

    const goodId =
      clean(
        existingData[i][0]
      );


    if (!goodId) {
      continue;
    }


    if (
      existingMap.has(
        goodId
      )
    ) {

      existingDuplicateCount++;

      /*
       * Keep FIRST existing occurrence locked.
       */
      continue;

    }


    existingMap.set(
      goodId,
      i + 2
    );

  }


  /**********************************************************
   * UPDATE EXISTING ROWS B:X
   *
   * IMPORTANT:
   *
   * A = NEVER TOUCHED
   * Y = NEVER TOUCHED
   *
   * Existing rows stay exactly where they are.
   **********************************************************/

  const dataToWrite =
    [];


  for (
    let i = 0;
    i < existingData.length;
    i++
  ) {

    const oldRow =
      existingData[i];


    const goodId =
      clean(
        oldRow[0]
      );


    /*
     * Existing B:X
     */
    const outputRow =
      oldRow.slice(
        1,
        24
      );


    if (
      goodId &&
      sourceMap.has(
        goodId
      )
    ) {

      const sourceRow =
        sourceMap.get(
          goodId
        );


      /*
       * Use current winspeed_data row to rebuild SearchText.
       */
      const effectiveRow =
        sourceRow.slice();


      /*
       * B:W
       */
      for (
        let sourceColumnIndex = 1;
        sourceColumnIndex < SOURCE_COLUMNS;
        sourceColumnIndex++
      ) {

        /*
         * If website_data import is broken:
         *
         * Keep old search_index value.
         */
        if (
          protectedSourceColumnIndexes.has(
            sourceColumnIndex
          )
        ) {

          effectiveRow[sourceColumnIndex] =
            oldRow[sourceColumnIndex];

          continue;

        }


        /*
         * outputRow begins at B.
         */
        outputRow[
          sourceColumnIndex - 1
        ] =
          sourceRow[
            sourceColumnIndex
          ];

      }


      /*
       * X = rebuild SearchText
       */
      outputRow[22] =
        buildSearchText(
          effectiveRow
        );

    }


    /*
     * If GoodID no longer exists in winspeed_data,
     * leave old B:X untouched.
     */
    dataToWrite.push(
      outputRow
    );

  }


  /**********************************************************
   * BULK WRITE B:X ONLY
   *
   * Column A GoodID is locked.
   * Column Y Thai is locked.
   **********************************************************/

  if (
    dataToWrite.length > 0
  ) {

    index
      .getRange(
        2,
        2,
        dataToWrite.length,
        23
      )
      .setValues(
        dataToWrite
      );

  }


  /**********************************************************
   * FIND NEW GoodIDs
   *
   * Existing GoodIDs stay in their current physical row.
   *
   * Only IDs not already in search_index are appended.
   **********************************************************/

  const newRows =
    [];


  for (
    let i = 0;
    i < sourceOrder.length;
    i++
  ) {

    const goodId =
      sourceOrder[i];


    if (
      existingMap.has(
        goodId
      )
    ) {

      continue;

    }


    const sourceRow =
      sourceMap.get(
        goodId
      );


    const searchText =
      buildSearchText(
        sourceRow
      );


    /*
     * A:X
     *
     * Y intentionally left blank.
     *
     * Gemini section below will handle Y.
     */
    newRows.push(
      sourceRow.concat([
        searchText
      ])
    );

  }


  /**********************************************************
   * APPEND NEW GoodIDs AT BOTTOM ONLY
   **********************************************************/

  let newStartRow = null;


  if (
    newRows.length > 0
  ) {

    newStartRow =
      Math.max(
        index.getLastRow() + 1,
        2
      );


    const requiredLastRow =
      newStartRow +
      newRows.length -
      1;


    if (
      requiredLastRow >
      index.getMaxRows()
    ) {

      index.insertRowsAfter(
        index.getMaxRows(),
        requiredLastRow -
        index.getMaxRows()
      );

    }


    /*
     * Write A:X for NEW rows only.
     *
     * Existing A is never touched.
     */
    index
      .getRange(
        newStartRow,
        1,
        newRows.length,
        24
      )
      .setValues(
        newRows
      );

  }


  SpreadsheetApp.flush();


  /**********************************************************
   * FILL BLANK SearchText_Thai WITH GEMINI
   *
   * Rules:
   *
   * X must not be blank
   * Y value must be blank
   * Y must not already contain a formula
   *
   * Existing pasted Thai values remain untouched.
   *
   * Existing Gemini formulas remain untouched.
   **********************************************************/

  const currentLastRow =
    index.getLastRow();


  let geminiAddedCount = 0;


  if (
    currentLastRow >= 2
  ) {

    const rowCount =
      currentLastRow - 1;


    const searchTexts =
      index
        .getRange(
          2,
          COL_SEARCH_TEXT,
          rowCount,
          1
        )
        .getDisplayValues();


    const thaiValues =
      index
        .getRange(
          2,
          COL_SEARCH_THAI,
          rowCount,
          1
        )
        .getDisplayValues();


    const thaiFormulas =
      index
        .getRange(
          2,
          COL_SEARCH_THAI,
          rowCount,
          1
        )
        .getFormulas();


    for (
      let i = 0;
      i < rowCount;
      i++
    ) {

      if (
        geminiAddedCount >=
        MAX_NEW_GEMINI_FORMULAS_PER_RUN
      ) {

        break;

      }


      const searchText =
        clean(
          searchTexts[i][0]
        );


      const thaiValue =
        clean(
          thaiValues[i][0]
        );


      const thaiFormula =
        clean(
          thaiFormulas[i][0]
        );


      /*
       * Only truly blank Y cells.
       */
      if (
        searchText &&
        !thaiValue &&
        !thaiFormula
      ) {

        const sheetRow =
          i + 2;


        index
          .getRange(
            sheetRow,
            COL_SEARCH_THAI
          )
          .setFormula(
            buildGeminiFormula(
              sheetRow
            )
          );


        geminiAddedCount++;

      }

    }

  }


  /**********************************************************
   * VALIDATE ALL winspeed_data GoodIDs EXIST
   *
   * Existing positions are still preserved.
   **********************************************************/

  SpreadsheetApp.flush();


  const validationLastRow =
    index.getLastRow();


  const finalGoodIds =
    validationLastRow >= 2

      ? index
          .getRange(
            2,
            1,
            validationLastRow - 1,
            1
          )
          .getDisplayValues()

      : [];


  const finalGoodIdSet =
    new Set();


  for (
    let i = 0;
    i < finalGoodIds.length;
    i++
  ) {

    const goodId =
      clean(
        finalGoodIds[i][0]
      );


    if (goodId) {

      finalGoodIdSet.add(
        goodId
      );

    }

  }


  const stillMissing =
    [];


  for (
    let i = 0;
    i < sourceOrder.length;
    i++
  ) {

    if (
      !finalGoodIdSet.has(
        sourceOrder[i]
      )
    ) {

      stillMissing.push(
        sourceOrder[i]
      );

    }

  }


  if (
    stillMissing.length > 0
  ) {

    throw new Error(
      'ERROR: ' +
      stillMissing.length +
      ' winspeed_data GoodIDs are still missing from search_index. Example: ' +
      stillMissing
        .slice(0, 10)
        .join(', ')
    );

  }


  /**********************************************************
   * FORMAT
   **********************************************************/

  index.setFrozenRows(1);


  index
    .getRange(
      1,
      1,
      1,
      25
    )
    .setFontWeight(
      'bold'
    );


  /**********************************************************
   * CLEAR CATEGORY CACHE
   **********************************************************/

  try {

    CacheService
      .getScriptCache()
      .remove(
        CONFIG.CATEGORY_CACHE_KEY
      );

  } catch (error) {

    Logger.log(
      'Cache warning: ' +
      error.message
    );

  }


  SpreadsheetApp.flush();


  /**********************************************************
   * LOG
   **********************************************************/

  Logger.log(
    '================================'
  );

  Logger.log(
    'search_index updated.'
  );

  Logger.log(
    'GoodID POSITION LOCK: ON'
  );

  Logger.log(
    'Existing GoodIDs moved: 0'
  );

  Logger.log(
    'Existing column A rewritten: NO'
  );

  Logger.log(
    'Existing column Y overwritten: NO'
  );

  Logger.log(
    'winspeed_data rows excluding header: ' +
    sourceData.length
  );

  Logger.log(
    'Unique valid winspeed_data GoodIDs: ' +
    sourceOrder.length
  );

  Logger.log(
    'Blank winspeed_data GoodIDs: ' +
    blankGoodIdCount
  );

  Logger.log(
    'Duplicate winspeed_data GoodIDs: ' +
    duplicateGoodIdCount
  );

  Logger.log(
    'Duplicate existing search_index GoodIDs: ' +
    existingDuplicateCount
  );

  Logger.log(
    'New GoodIDs appended: ' +
    newRows.length
  );

  Logger.log(
    'New Gemini formulas added: ' +
    geminiAddedCount
  );

  Logger.log(
    'GoodIDs still missing after update: ' +
    stillMissing.length
  );


  if (
    protectedSourceColumnIndexes.size > 0
  ) {

    const protectedNames =
      Array.from(
        protectedSourceColumnIndexes
      )
        .map(
          columnIndex =>
            headers[columnIndex]
        )
        .join(', ');


    Logger.log(
      'IMPORTRANGE SAFETY - preserved columns: ' +
      protectedNames
    );

  } else {

    Logger.log(
      'website_data import check: OK.'
    );

  }


  Logger.log(
    '================================'
  );

}