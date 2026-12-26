const CONFIG = {
  SPREADSHEET_ID: '11_sW7X_HX37Wc89PAOQpXMDtEdKL8I10mvnoOwaFK_Y',
  SOURCE_SHEET: 'winspeed_data',
  SEARCH_SHEET: 'search_index',
  USER_SHEET: 'user',
  MAX_RESULTS: 100,
  SEARCH_INDEX_COLS: 25, // A:Y
  CATEGORY_CACHE_KEY: '75_product_category_ranges_v3',
  CATEGORY_CACHE_SECONDS: 21600,

  // Google OAuth 2.0 (Web application)
  GOOGLE_CLIENT_ID: '419498971576-7cqgomilmg6go3tcotdrj2f9mmebidcb.apps.googleusercontent.com',
  OAUTH_REDIRECT_URI: 'https://script.google.com/macros/s/AKfycbxs2hfhVsv91l8d35iqf8r7kw1Zyo-F7G-u_RYfX0eSoa4eqdzujMCxv0Q8JNFlc5lg/exec',
  OAUTH_STATE_SECONDS: 600,
  OAUTH_STATE_PREFIX: '75_oauth_state_',

  // Product Finder session
  USER_SESSION_SECONDS: 2592000,
SESSION_CACHE_SECONDS: 21600,
  SESSION_PREFIX: '75_session_'
};

const SEARCH_HEADERS = [
  'GoodID',
  'GoodCode',
  'GoodName1',
  'ราคาสินค้า',
  'ยี่ห้อ',
  'Product Type',
  'Power Type',
  'Category1',
  'Category2',
  'Total Stock',
  'จำนวนสินค้ากำลังเข้าทั้งหมด',
  'url',
  'link image',
  'title',
  'Features and Specifications',
  'Main Category',
  'Sub Category',
  'Stock NI',
  'Stock SH',
  'Stock PK',
  'Stock SM',
  'Stock 04',
  'Now',
  'SearchText',
  'SearchText_Thai'
];


/************************************************************
 * WEB APP
 ************************************************************/

function doGet(e) {
  e = e || { parameter: {} };
  const p = e.parameter || {};

  // Google OAuth callback.
  if (p.code || p.error) {
    return handleGoogleOAuthCallback_(p);
  }

  return HtmlService
    .createTemplateFromFile('Index')
    .evaluate()
    .setTitle('Sevenfive Product Finder')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}


/************************************************************
 * START GOOGLE LOGIN
 *
 * Index.html calls this once when the user clicks
 * "Continue with Google".
 ************************************************************/

function getGoogleLoginUrl() {
  validateOAuthConfig_();

  const state = Utilities.getUuid() + Utilities.getUuid();
  const stateKey = CONFIG.OAUTH_STATE_PREFIX + hashKey_(state);

  CacheService
    .getScriptCache()
    .put(
      stateKey,
      '1',
      CONFIG.OAUTH_STATE_SECONDS
    );

  const params = {
    client_id: CONFIG.GOOGLE_CLIENT_ID,
    redirect_uri: CONFIG.OAUTH_REDIRECT_URI,
    response_type: 'code',
    scope: 'openid email',
    state: state,
    access_type: 'online',
    include_granted_scopes: 'true',
    prompt: 'select_account'
  };

  return 'https://accounts.google.com/o/oauth2/v2/auth?' +
    Object.keys(params)
      .map(function(key) {
        return encodeURIComponent(key) + '=' + encodeURIComponent(params[key]);
      })
      .join('&');
}


/************************************************************
 * GOOGLE OAUTH CALLBACK
 ************************************************************/

function handleGoogleOAuthCallback_(p) {
  try {
    validateOAuthConfig_();

    if (p.error) {
      return createOAuthResultPage_(
        false,
        '',
        'Google sign-in was cancelled or denied.'
      );
    }

    const state = clean_(p.state);
    const code = clean_(p.code);

    if (!state || !code) {
      return createOAuthResultPage_(false, '', 'Invalid Google sign-in response.');
    }

    const stateKey = CONFIG.OAUTH_STATE_PREFIX + hashKey_(state);
    const cache = CacheService.getScriptCache();

    if (!cache.get(stateKey)) {
      return createOAuthResultPage_(false, '', 'Login request expired. Please try again.');
    }

    // One-time CSRF state.
    cache.remove(stateKey);

    const tokenResponse = exchangeGoogleAuthCode_(code);

    if (!tokenResponse || !tokenResponse.id_token) {
      return createOAuthResultPage_(false, '', 'Unable to verify Google account.');
    }

    const googleUser = verifyGoogleIdToken_(tokenResponse.id_token);

    if (!googleUser || !googleUser.email) {
      return createOAuthResultPage_(false, '', 'Unable to verify Google account.');
    }

    const email = normalizeEmail_(googleUser.email);

    // IMPORTANT: user sheet is checked only here, at login.
    if (!isWorkingUser_(email)) {
      return createOAuthResultPage_(false, '', 'This Google account is not authorised.');
    }

    const sessionToken = Utilities.getUuid() + Utilities.getUuid();
    const expiresAt = Date.now() + CONFIG.USER_SESSION_SECONDS * 1000;

    saveSession_(sessionToken, {
      email: email,
      googleSub: clean_(googleUser.sub),
      expiresAt: expiresAt
    });

    return createOAuthResultPage_(true, sessionToken, '');

  } catch (error) {
    return createOAuthResultPage_(
      false,
      '',
      error && error.message ? error.message : 'Google sign-in failed.'
    );
  }
}


/************************************************************
 * EXCHANGE AUTHORIZATION CODE FOR TOKENS
 ************************************************************/

function exchangeGoogleAuthCode_(code) {
  const response = UrlFetchApp.fetch(
    'https://oauth2.googleapis.com/token',
    {
      method: 'post',
      contentType: 'application/x-www-form-urlencoded',
      payload: {
        code: code,
        client_id: CONFIG.GOOGLE_CLIENT_ID,
        client_secret: getGoogleClientSecret_(),
        redirect_uri: CONFIG.OAUTH_REDIRECT_URI,
        grant_type: 'authorization_code'
      },
      muteHttpExceptions: true
    }
  );

  if (response.getResponseCode() !== 200) {
    let detail = '';
    try {
      const parsed = JSON.parse(response.getContentText());
      detail = parsed.error_description || parsed.error || '';
    } catch (ignore) {}

    throw new Error(
      detail
        ? 'Google OAuth error: ' + detail
        : 'Google OAuth token exchange failed.'
    );
  }

  return JSON.parse(response.getContentText());
}


/************************************************************
 * VERIFY GOOGLE ID TOKEN
 ************************************************************/

function verifyGoogleIdToken_(idToken) {
  const response = UrlFetchApp.fetch(
    'https://oauth2.googleapis.com/tokeninfo?id_token=' +
      encodeURIComponent(idToken),
    {
      method: 'get',
      muteHttpExceptions: true
    }
  );

  if (response.getResponseCode() !== 200) {
    return null;
  }

  let payload;
  try {
    payload = JSON.parse(response.getContentText());
  } catch (error) {
    return null;
  }

  const issuer = clean_(payload.iss);
  const audience = clean_(payload.aud);
  const email = normalizeEmail_(payload.email);
  const emailVerified =
    payload.email_verified === true ||
    String(payload.email_verified || '').toLowerCase() === 'true';
  const exp = Number(payload.exp || 0);

  if (
    audience !== CONFIG.GOOGLE_CLIENT_ID ||
    (issuer !== 'accounts.google.com' && issuer !== 'https://accounts.google.com') ||
    !email ||
    !emailVerified ||
    !exp ||
    exp * 1000 <= Date.now()
  ) {
    return null;
  }

  return {
    email: email,
    sub: clean_(payload.sub)
  };
}


/************************************************************
 * OAUTH RESULT PAGE
 *
 * Redirects back to the clean Web App URL and puts the
 * Product Finder session token in the URL fragment (#),
 * so the token is not sent to Google Apps Script as a query
 * parameter.
 ************************************************************/

function createOAuthResultPage_(ok, sessionToken, message) {
  const appUrl = CONFIG.OAUTH_REDIRECT_URI;

  if (ok) {
    const target = appUrl + '#session=' + encodeURIComponent(sessionToken);

    return HtmlService
      .createHtmlOutput(
        '<!DOCTYPE html><html><head><base target="_top">' +
        '<meta name="viewport" content="width=device-width, initial-scale=1">' +
        '</head><body style="font-family:Arial,sans-serif;text-align:center;padding:40px">' +
        '<p>Signing you in...</p>' +
        '<script>window.top.location.replace(' + JSON.stringify(target) + ');<\/script>' +
        '<p><a target="_top" href="' + escapeHtmlServer_(target) + '">Continue</a></p>' +
        '</body></html>'
      )
      .setTitle('Sevenfive Product Finder');
  }

  return HtmlService
    .createHtmlOutput(
      '<!DOCTYPE html><html><head><base target="_top">' +
      '<meta name="viewport" content="width=device-width, initial-scale=1">' +
      '</head><body style="font-family:Arial,sans-serif;text-align:center;padding:40px">' +
      '<h3>Unable to sign in</h3>' +
      '<p>' + escapeHtmlServer_(message || 'Google sign-in failed.') + '</p>' +
      '<p><a target="_top" href="' + escapeHtmlServer_(appUrl) + '">Back to Product Finder</a></p>' +
      '</body></html>'
    )
    .setTitle('Sevenfive Product Finder');
}


/************************************************************
 * OAUTH CONFIG CHECK
 ************************************************************/

function getGoogleClientSecret_() {
  const secret = PropertiesService
    .getScriptProperties()
    .getProperty('GOOGLE_CLIENT_SECRET');

  if (!clean_(secret)) {
    throw new Error('GOOGLE_CLIENT_SECRET_NOT_CONFIGURED');
  }

  return clean_(secret);
}


function validateOAuthConfig_() {
  if (!clean_(CONFIG.GOOGLE_CLIENT_ID)) {
    throw new Error('GOOGLE_CLIENT_ID_NOT_CONFIGURED');
  }

  getGoogleClientSecret_();

  if (!clean_(CONFIG.OAUTH_REDIRECT_URI)) {
    throw new Error('OAUTH_REDIRECT_URI_NOT_CONFIGURED');
  }
}


/************************************************************
 * CHECK EXISTING PRODUCT FINDER SESSION
 ************************************************************/

function checkSession(token) {
  const session = getSession_(token);

  if (!session) {
    return { valid: false };
  }

  return {
    valid: true,
    email: session.email,
    expiresAt: session.expiresAt
  };
}


/************************************************************
 * LOGOUT
 ************************************************************/

function logoutSession(token) {
  token = clean_(token);

  if (!token) {
    return { ok: true };
  }

  const key = CONFIG.SESSION_PREFIX + hashKey_(token);

  CacheService.getScriptCache().remove(key);
  PropertiesService.getScriptProperties().deleteProperty(key);

  return { ok: true };
}


/************************************************************
 * AUTHORISATION
 *
 * Normal searches DO NOT:
 * - call Google OAuth
 * - read tab user
 *
 * They only validate the existing session token.
 ************************************************************/

function requireAuthorizedUser_(token) {
  const session = getSession_(token);

  if (!session) {
    throw new Error('SESSION_EXPIRED');
  }

  return session;
}


/************************************************************
 * SESSION
 ************************************************************/

function getSession_(token) {
  token = clean_(token);

  if (!token) {
    return null;
  }

  const key = CONFIG.SESSION_PREFIX + hashKey_(token);
  const cache = CacheService.getScriptCache();

  // Fast cache first.
  let raw = cache.get(key);

  if (raw) {
    try {
      const session = JSON.parse(raw);

      if (
        session &&
        session.email &&
        Number(session.expiresAt) > Date.now()
      ) {
        return session;
      }
    } catch (ignore) {}

    cache.remove(key);
  }

  // Persistent 24-hour session store.
  const properties = PropertiesService.getScriptProperties();
  raw = properties.getProperty(key);

  if (!raw) {
    return null;
  }

  let session;

  try {
    session = JSON.parse(raw);
  } catch (error) {
    properties.deleteProperty(key);
    return null;
  }

  if (
    !session ||
    !session.email ||
    Number(session.expiresAt) <= Date.now()
  ) {
    properties.deleteProperty(key);
    cache.remove(key);
    return null;
  }

  const secondsLeft = Math.max(
    1,
    Math.floor((Number(session.expiresAt) - Date.now()) / 1000)
  );

  cache.put(
    key,
    JSON.stringify(session),
    Math.min(secondsLeft, CONFIG.SESSION_CACHE_SECONDS)
  );

  return session;
}


function saveSession_(token, session) {
  const key = CONFIG.SESSION_PREFIX + hashKey_(token);
  const raw = JSON.stringify(session);

  PropertiesService
    .getScriptProperties()
    .setProperty(key, raw);

  CacheService
    .getScriptCache()
    .put(
      key,
      raw,
      CONFIG.SESSION_CACHE_SECONDS
    );
}


/************************************************************
 * USER SHEET
 *
 * C = email
 * D = working status
 *
 * Called ONLY after successful Google login.
 ************************************************************/

function isWorkingUser_(email) {
  email = normalizeEmail_(email);

  if (!email) {
    return false;
  }

  const ss = SpreadsheetApp.openById(
    CONFIG.SPREADSHEET_ID
  );

  const sheet = ss.getSheetByName(
    CONFIG.USER_SHEET
  );

  if (!sheet) {
    throw new Error(
      'Sheet not found: ' +
      CONFIG.USER_SHEET
    );
  }

  const lastRow = sheet.getLastRow();

  if (lastRow < 2) {
    return false;
  }

  const users = sheet
    .getRange(2, 3, lastRow - 1, 2)
    .getDisplayValues();

  for (let i = 0; i < users.length; i++) {
    const allowedEmail = normalizeEmail_(users[i][0]);
    const status = normalize_(users[i][1]);

    if (
      allowedEmail === email &&
      (
        status === 'working' ||
        status === 'permanent'
      )
    ) {
      return true;
    }
  }

  return false;
}


/************************************************************
 * AUTH HELPERS
 ************************************************************/

function normalizeEmail_(value) {
  return String(value || '')
    .trim()
    .toLowerCase();
}


function hashKey_(value) {
  const digest = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    String(value || ''),
    Utilities.Charset.UTF_8
  );

  return digest
    .map(function(byte) {
      const v = byte < 0 ? byte + 256 : byte;
      return ('0' + v.toString(16)).slice(-2);
    })
    .join('');
}


/************************************************************
 * MAIN SEARCH
 ************************************************************/

function searchProducts(
  sessionToken,
  productQuery,
  specQuery,
  productTypes
) {

  requireAuthorizedUser_(
    sessionToken
  );


  productQuery =
    clean_(
      productQuery
    );


  specQuery =
    clean_(
      specQuery
    );


  if (!productQuery) {

    return {
      count: 0,
      products: [],
      message:
        'Please enter a product name.'
    };

  }


  productTypes =
    Array.isArray(
      productTypes
    )
      ? productTypes
          .map(
            normalize_
          )
          .filter(
            Boolean
          )
      : [];


  if (
    productTypes.length === 0
  ) {

    return {
      count: 0,
      products: [],
      message:
        'Please select at least one Product Type.'
    };

  }


  const productSearch =
    parseProductQuery_(
      productQuery
    );


  const specSearch =
    parseSpecQuery_(
      specQuery
    );


  const candidates =
    getSearchCandidates_(
      productSearch.words
    );


  let products =
    filterSearchData_(
      candidates.rows,
      productSearch,
      specSearch,
      productTypes
    );


  if (
    products.length === 0 &&
    candidates.usedCategoryFilter
  ) {

    products =
      filterSearchData_(
        getAllSearchIndexData_(),
        productSearch,
        specSearch,
        productTypes
      );

  }


  products.sort(
    sortProducts_
  );


  const result =
    products.slice(
      0,
      CONFIG.MAX_RESULTS
    );


  return {

    productQuery:
      productQuery,

    specQuery:
      specQuery,

    count:
      result.length,

    products:
      result

  };

}


/************************************************************
 * FILTER SEARCH DATA
 *
 * search_index:
 *
 * A  GoodID
 * B  GoodCode
 * C  GoodName1
 * D  ราคาสินค้า
 * E  ยี่ห้อ
 * F  Product Type
 * G  Power Type
 * H  Category1
 * I  Category2
 * J  Total Stock
 * K  Incoming
 * L  url
 * M  link image
 * N  title
 * O  Features and Specifications
 * P  Main Category
 * Q  Sub Category
 * R  Stock NI
 * S  Stock SH
 * T  Stock PK
 * U  Stock SM
 * V  Stock 04
 * W  Now
 * X  SearchText
 * Y  SearchText_Thai
 ************************************************************/

function filterSearchData_(
  data,
  productSearch,
  specSearch,
  selectedTypes
) {

  const products = [];


  for (
    let i = 0;
    i < data.length;
    i++
  ) {

    const row =
      data[i];


    const product = {

      goodId:
        clean_(
          row[0]
        ),

      goodCode:
        clean_(
          row[1]
        ),

      goodName:
        clean_(
          row[2]
        ),

      price:
        number_(
          row[3]
        ),

      brand:
        clean_(
          row[4]
        ),

      productType:
        clean_(
          row[5]
        ),

      powerType:
        clean_(
          row[6]
        ),

      category1:
        clean_(
          row[7]
        ),

      category2:
        clean_(
          row[8]
        ),

      totalStock:
        number_(
          row[9]
        ),

      incoming:
        number_(
          row[10]
        ),

      website:
        clean_(
          row[11]
        ),

      image:
        clean_(
          row[12]
        ),

      title:
        clean_(
          row[13]
        ),

      features:
        clean_(
          row[14]
        ),

      mainCategory:
        clean_(
          row[15]
        ),

      subCategory:
        clean_(
          row[16]
        ),

      stockNI:
        number_(
          row[17]
        ),

      stockSH:
        number_(
          row[18]
        ),

      stockPK:
        number_(
          row[19]
        ),

      stockSM:
        number_(
          row[20]
        ),

      stock04:
        number_(
          row[21]
        ),

      now:
        clean_(
          row[22]
        ),

      searchText:
        normalize_(
          row[23]
        ),

      searchTextThai:
        normalize_(
          row[24]
        )

    };


    if (!product.goodId) {

      continue;

    }


    /********************************************************
     * PRODUCT TYPE FILTER
     ********************************************************/

    if (
      !productTypeSelected_(
        product.productType,
        selectedTypes
      )
    ) {

      continue;

    }


    /********************************************************
     * PRODUCT NAME SEARCH
     ********************************************************/

    const nameText =
      normalize_(
        [

          product.goodCode,
          product.goodName,
          product.brand,

          product.category1,
          product.category2,

          product.title,

          product.mainCategory,
          product.subCategory,

          product.searchText,
          product.searchTextThai

        ].join(' ')
      );


    if (
      !allTermsMatch_(
        nameText,
        productSearch.words
      )
    ) {

      continue;

    }


    /********************************************************
     * POWER TYPE
     ********************************************************/

    if (
      specSearch.powerType &&
      !powerMatches_(
        product.powerType,
        specSearch.powerType
      )
    ) {

      continue;

    }


    const primarySpecText =
      [

        product.goodName,
        product.title

      ].join(' ');


    /********************************************************
     * WATTAGE
     ********************************************************/

    if (
      specSearch.wattage !== null
    ) {

      const primaryResult =
        evaluateWattage_(
          primarySpecText,
          specSearch.wattage
        );


      if (
        primaryResult ===
        'different'
      ) {

        continue;

      }


      if (
        primaryResult !== 'exact' &&
        !matchesWattage_(
          product.features,
          specSearch.wattage
        )
      ) {

        continue;

      }

    }


    /********************************************************
     * VOLTAGE
     ********************************************************/

    if (
      specSearch.voltage !== null
    ) {

      const primaryResult =
        evaluateVoltage_(
          primarySpecText,
          specSearch.voltage
        );


      if (
        primaryResult ===
        'different'
      ) {

        continue;

      }


      if (
        primaryResult !== 'exact' &&
        !matchesVoltage_(
          product.features,
          specSearch.voltage
        )
      ) {

        continue;

      }

    }


    /********************************************************
     * LITRE CAPACITY
     ********************************************************/

    if (
      specSearch.capacityLitres !==
      null
    ) {

      const primaryResult =
        evaluateCapacity_(
          primarySpecText,
          specSearch.capacityLitres
        );


      if (
        primaryResult ===
        'different'
      ) {

        continue;

      }


      if (
        primaryResult !==
        'exact'
      ) {

        const fallbackResult =
          evaluateCapacity_(
            product.features,
            specSearch.capacityLitres
          );


        if (
          fallbackResult !==
          'exact'
        ) {

          continue;

        }

      }

    }


    /********************************************************
     * GN SIZE
     ********************************************************/

    if (
      specSearch.gnSize
    ) {

      const primaryResult =
        evaluateGnSize_(
          primarySpecText,
          specSearch.gnSize
        );


      if (
        primaryResult ===
        'different'
      ) {

        continue;

      }


      if (
        primaryResult !==
        'exact'
      ) {

        const fallbackResult =
          evaluateGnSize_(
            product.features,
            specSearch.gnSize
          );


        if (
          fallbackResult !==
          'exact'
        ) {

          continue;

        }

      }

    }


    /********************************************************
     * TANK COUNT
     ********************************************************/

    if (
      specSearch.tanks !== null
    ) {

      const primaryInfo =
        getTankCountInfo_(
          primarySpecText
        );


      if (
        primaryInfo.found
      ) {

        if (
          !primaryInfo
            .counts
            .includes(
              specSearch.tanks
            )
        ) {

          continue;

        }

      } else {

        if (
          !matchesTankCount_(
            product.features,
            specSearch.tanks
          )
        ) {

          continue;

        }

      }

    }


    /********************************************************
     * BASKET COUNT
     ********************************************************/

    if (
      specSearch.baskets !== null
    ) {

      const primaryInfo =
        getBasketCountInfo_(
          primarySpecText
        );


      if (
        primaryInfo.found
      ) {

        if (
          !primaryInfo
            .counts
            .includes(
              specSearch.baskets
            )
        ) {

          continue;

        }

      } else {

        if (
          !matchesBasketCount_(
            product.features,
            specSearch.baskets
          )
        ) {

          continue;

        }

      }

    }


    /********************************************************
     * FULL SEARCH TEXT
     ********************************************************/

    const fullSearchText =
      normalize_(
        [

          product.searchText,
          product.searchTextThai,
          product.features

        ].join(' ')
      );


    if (
      !allTermsMatch_(
        fullSearchText,
        specSearch.words
      )
    ) {

      continue;

    }


    /********************************************************
     * RETURN TO HTML
     ********************************************************/

    products.push({

      goodId:
        product.goodId,

      goodCode:
        product.goodCode,

      sku:
        product.goodCode,

      brand:
        product.brand,

      goodName:
        product.goodName,

      title:
        product.title,

      features:
        product.features,

      category1:
        product.category1,

      category2:
        product.category2,

      mainCategory:
        product.mainCategory,

      subCategory:
        product.subCategory ||
        product.category2,

      productType:
        product.productType,

      powerType:
        product.powerType,

      totalStock:
        product.totalStock,

      incoming:
        product.incoming,

      price:
        product.price,

      image:
        product.image,

      website:
        product.website,

      stockNI:
        product.stockNI,

      stockSH:
        product.stockSH,

      stockPK:
        product.stockPK,

      stockSM:
        product.stockSM,

      stock04:
        product.stock04,

      now:
        product.now,

      status:
        getStatus_(
          product.goodName
        )

    });

  }


  return products;

}


/************************************************************
 * PRODUCT TYPE FILTER
 ************************************************************/

function productTypeSelected_(
  productType,
  selectedTypes
) {

  const type =
    normalize_(
      productType
    );


  for (
    const selected
    of selectedTypes
  ) {

    if (
      selected === 'equipment' &&
      type === 'equipment'
    ) {

      return true;

    }


    if (
      selected === 'spare' &&
      type === 'spare parts'
    ) {

      return true;

    }


    if (
      selected === 'other' &&
      (
        type ===
          'general product' ||

        type ===
          'accessory' ||

        type ===
          'ใช้ภายใน'
      )
    ) {

      return true;

    }

  }


  return false;

}


/************************************************************
 * FAST CATEGORY SEARCH
 *
 * Category2 = column I
 ************************************************************/

function getSearchCandidates_(
  searchWords
) {

  const ss =
    SpreadsheetApp.openById(
      CONFIG.SPREADSHEET_ID
    );


  const sheet =
    ss.getSheetByName(
      CONFIG.SEARCH_SHEET
    );


  if (!sheet) {

    throw new Error(
      'Sheet "' +
      CONFIG.SEARCH_SHEET +
      '" not found.'
    );

  }


  const map =
    getCategoryRangeMap_(
      sheet
    );


  const words =
    (searchWords || [])
      .map(
        normalize_
      )
      .filter(
        Boolean
      );


  const matchingCategories =
    [];


  Object
    .keys(
      map
    )
    .forEach(
      function(category) {

        for (
          const word
          of words
        ) {

          if (
            word.length >= 3 &&
            category.includes(
              word
            )
          ) {

            matchingCategories.push(
              category
            );

            break;

          }

        }

      }
    );


  if (
    matchingCategories.length === 0
  ) {

    return {

      rows:
        getAllSearchIndexData_(),

      usedCategoryFilter:
        false

    };

  }


  const rows =
    [];


  matchingCategories
    .sort()
    .forEach(
      function(category) {

        const info =
          map[
            category
          ];


        if (
          !info ||
          !info.count
        ) {

          return;

        }


        const values =
          sheet
            .getRange(

              info.startRow,

              1,

              info.count,

              CONFIG
                .SEARCH_INDEX_COLS

            )
            .getValues();


        rows.push(
          ...values
        );

      }
    );


  return {

    rows:
      rows,

    usedCategoryFilter:
      true

  };

}


/************************************************************
 * CATEGORY RANGE CACHE
 ************************************************************/

function getCategoryRangeMap_(
  sheet
) {

  const cache =
    CacheService
      .getScriptCache();


  try {

    const cached =
      cache.get(
        CONFIG.CATEGORY_CACHE_KEY
      );


    if (cached) {

      return JSON.parse(
        cached
      );

    }

  } catch (error) {
  }


  const lastRow =
    sheet.getLastRow();


  if (
    lastRow < 2
  ) {

    return {};

  }


  const categories =
    sheet
      .getRange(

        2,

        9,

        lastRow - 1,

        1

      )
      .getDisplayValues();


  const map =
    {};


  for (
    let i = 0;
    i < categories.length;
    i++
  ) {

    const category =
      normalize_(
        categories[i][0]
      );


    if (!category) {

      continue;

    }


    const sheetRow =
      i + 2;


    if (
      !map[
        category
      ]
    ) {

      map[
        category
      ] = {

        startRow:
          sheetRow,

        count:
          1

      };

    } else {

      map[
        category
      ].count++;

    }

  }


  try {

    cache.put(

      CONFIG.CATEGORY_CACHE_KEY,

      JSON.stringify(
        map
      ),

      CONFIG.CATEGORY_CACHE_SECONDS

    );

  } catch (error) {
  }


  return map;

}


/************************************************************
 * COMPLETE SEARCH INDEX
 ************************************************************/

function getAllSearchIndexData_() {

  const ss =
    SpreadsheetApp.openById(
      CONFIG.SPREADSHEET_ID
    );


  const sheet =
    ss.getSheetByName(
      CONFIG.SEARCH_SHEET
    );


  if (!sheet) {

    throw new Error(
      'Sheet "' +
      CONFIG.SEARCH_SHEET +
      '" not found.'
    );

  }


  const lastRow =
    sheet.getLastRow();


  if (
    lastRow < 2
  ) {

    return [];

  }


  return sheet
    .getRange(

      2,

      1,

      lastRow - 1,

      CONFIG
        .SEARCH_INDEX_COLS

    )
    .getValues();

}


/************************************************************
 * PRODUCT QUERY
 ************************************************************/

function parseProductQuery_(
  query
) {

  const q =
    normalize_(
      query
    );


  const stopWords =
    new Set([

      'product',
      'products',
      'equipment',

      'machine',
      'machines',

      'show',
      'find',
      'need',
      'want',
      'please',

      'all',

      'model',
      'models'

    ]);


  const words =
    tokenize_(
      q
    )
      .filter(
        word =>
          !stopWords.has(
            word
          )
      );


  return {
    words:
      words
  };

}


/************************************************************
 * SPEC QUERY
 ************************************************************/

function parseSpecQuery_(
  query
) {

  const q =
    normalize_(
      query
    );


  const result = {

    powerType:
      '',

    wattage:
      null,

    voltage:
      null,

    capacityLitres:
      null,

    gnSize:
      '',

    tanks:
      null,

    baskets:
      null,

    words:
      []

  };


  if (!q) {

    return result;

  }


  /**********************************************************
   * POWER
   **********************************************************/

  if (
    q.includes(
      'gas'
    ) ||

    q.includes(
      'lpg'
    ) ||

    q.includes(
      'แก๊ส'
    ) ||

    q.includes(
      'ก๊าซ'
    )
  ) {

    result.powerType =
      'GAS';

  }


  if (
    q.includes(
      'electric'
    ) ||

    q.includes(
      'electricity'
    ) ||

    q.includes(
      'ไฟฟ้า'
    ) ||

    /\belec\b/.test(
      q
    )
  ) {

    result.powerType =
      'ELECTRICITY';

  }


  /**********************************************************
   * WATTAGE
   **********************************************************/

  const wattMatch =
    q.match(
      /(\d+(?:\.\d+)?)\s*(kw|kilowatt|kilowatts|w|watt|watts)\b/i
    );


  if (
    wattMatch
  ) {

    let value =
      Number(
        wattMatch[1]
      );


    const unit =
      normalize_(
        wattMatch[2]
      );


    if (
      unit === 'kw' ||

      unit ===
        'kilowatt' ||

      unit ===
        'kilowatts'
    ) {

      value *=
        1000;

    }


    result.wattage =
      value;

  }


  /**********************************************************
   * VOLTAGE
   **********************************************************/

  const voltageMatch =
    q.match(
      /(\d+(?:\.\d+)?)\s*(?:v|volt|volts)\b/i
    );


  if (
    voltageMatch
  ) {

    result.voltage =
      Number(
        voltageMatch[1]
      );

  }


  /**********************************************************
   * CAPACITY
   **********************************************************/

  const capacityMatch =
    q.match(
      /(\d+(?:\.\d+)?)\s*(?:l|lt|lts|ltr|ltrs|liter|liters|litre|litres)\b/i
    );


  if (
    capacityMatch
  ) {

    result.capacityLitres =
      Number(
        capacityMatch[1]
      );

  }


  /**********************************************************
   * GN SIZE
   **********************************************************/

  const gnMatch =
    q.match(
      /\b(?:gn\s*)?(\d+\s*\/\s*\d+)\b/i
    );


  if (
    gnMatch
  ) {

    result.gnSize =
      gnMatch[1]
        .replace(
          /\s+/g,
          ''
        );

  }


  /**********************************************************
   * TANK
   **********************************************************/

  const tankMatch =
    q.match(
      /\b(\d+)\s*[- ]?tanks?\b/i
    );


  if (
    tankMatch
  ) {

    result.tanks =
      Number(
        tankMatch[1]
      );

  } else if (
    q.includes(
      'single tank'
    )
  ) {

    result.tanks =
      1;

  } else if (
    q.includes(
      'double tank'
    ) ||

    q.includes(
      'dual tank'
    )
  ) {

    result.tanks =
      2;

  }


  /**********************************************************
   * BASKET
   **********************************************************/

  const basketMatch =
    q.match(
      /\b(\d+)\s*[- ]?baskets?\b/i
    );


  if (
    basketMatch
  ) {

    result.baskets =
      Number(
        basketMatch[1]
      );

  } else if (
    q.includes(
      'single basket'
    )
  ) {

    result.baskets =
      1;

  } else if (
    q.includes(
      'double basket'
    ) ||

    q.includes(
      'dual basket'
    )
  ) {

    result.baskets =
      2;

  }


  /**********************************************************
   * REMOVE STRUCTURED TERMS
   **********************************************************/

  let remaining =
    q;


  remaining =
    remaining.replace(
      /\d+(?:\.\d+)?\s*(?:kw|kilowatt|kilowatts|w|watt|watts)\b/gi,
      ' '
    );


  remaining =
    remaining.replace(
      /\d+(?:\.\d+)?\s*(?:v|volt|volts)\b/gi,
      ' '
    );


  remaining =
    remaining.replace(
      /\d+(?:\.\d+)?\s*(?:l|lt|lts|ltr|ltrs|liter|liters|litre|litres)\b/gi,
      ' '
    );


  remaining =
    remaining.replace(
      /\b(?:gn\s*)?\d+\s*\/\s*\d+\b/gi,
      ' '
    );


  remaining =
    remaining.replace(
      /\b\d+\s*[- ]?tanks?\b/gi,
      ' '
    );


  remaining =
    remaining.replace(
      /\b(single|double|dual)\s+tank\b/gi,
      ' '
    );


  remaining =
    remaining.replace(
      /\b\d+\s*[- ]?baskets?\b/gi,
      ' '
    );


  remaining =
    remaining.replace(
      /\b(single|double|dual)\s+basket\b/gi,
      ' '
    );


  remaining =
    remaining.replace(
      /\b(gas|lpg|electric|electricity|elec)\b/gi,
      ' '
    );


  remaining =
    remaining.replace(
      /(แก๊ส|ก๊าซ|ไฟฟ้า)/g,
      ' '
    );


  result.words =
    tokenize_(
      remaining
    );


  return result;

}


/************************************************************
 * GN SIZE
 ************************************************************/

function evaluateGnSize_(
  text,
  requestedSize
) {

  text =
    normalize_(
      text
    );


  requestedSize =
    String(
      requestedSize || ''
    )
      .replace(
        /\s+/g,
        ''
      );


  const sizes =
    [];


  const regex =
    /(?:\bgn\s*)?(\d+\s*\/\s*\d+)\b/gi;


  let match;


  while (
    (
      match =
        regex.exec(
          text
        )
    ) !== null
  ) {

    sizes.push(
      match[1]
        .replace(
          /\s+/g,
          ''
        )
    );

  }


  const unique =
    [
      ...new Set(
        sizes
      )
    ];


  if (
    unique.includes(
      requestedSize
    )
  ) {

    return 'exact';

  }


  if (
    unique.length > 0
  ) {

    return 'different';

  }


  return '';

}


/************************************************************
 * TERM MATCH
 ************************************************************/

function allTermsMatch_(
  text,
  words
) {

  if (
    !words ||
    words.length === 0
  ) {

    return true;

  }


  text =
    normalize_(
      text
    );


  for (
    const word
    of words
  ) {

    if (
      !text.includes(
        normalize_(
          word
        )
      )
    ) {

      return false;

    }

  }


  return true;

}


/************************************************************
 * WATTAGE
 ************************************************************/

function evaluateWattage_(
  text,
  requestedWatt
) {

  text =
    normalize_(
      text
    );


  const values =
    [];


  let match;


  const wattRegex =
    /(\d+(?:\.\d+)?)\s*(?:w|watt|watts)\b/gi;


  while (
    (
      match =
        wattRegex.exec(
          text
        )
    ) !== null
  ) {

    values.push(
      Number(
        match[1]
      )
    );

  }


  const kwRegex =
    /(\d+(?:\.\d+)?)\s*(?:kw|kilowatt|kilowatts)\b/gi;


  while (
    (
      match =
        kwRegex.exec(
          text
        )
    ) !== null
  ) {

    values.push(
      Number(
        match[1]
      ) *
      1000
    );

  }


  if (
    values.includes(
      requestedWatt
    )
  ) {

    return 'exact';

  }


  if (
    values.length > 0
  ) {

    return 'different';

  }


  return '';

}


function matchesWattage_(
  text,
  requestedWatt
) {

  return (
    evaluateWattage_(
      text,
      requestedWatt
    ) ===
    'exact'
  );

}


/************************************************************
 * VOLTAGE
 ************************************************************/

function evaluateVoltage_(
  text,
  requestedVoltage
) {

  text =
    normalize_(
      text
    );


  const values =
    [];


  const regex =
    /(\d+(?:\.\d+)?)\s*(?:v|volt|volts)\b/gi;


  let match;


  while (
    (
      match =
        regex.exec(
          text
        )
    ) !== null
  ) {

    values.push(
      Number(
        match[1]
      )
    );

  }


  if (
    values.includes(
      requestedVoltage
    )
  ) {

    return 'exact';

  }


  if (
    values.length > 0
  ) {

    return 'different';

  }


  return '';

}


function matchesVoltage_(
  text,
  requestedVoltage
) {

  return (
    evaluateVoltage_(
      text,
      requestedVoltage
    ) ===
    'exact'
  );

}


/************************************************************
 * CAPACITY
 ************************************************************/

function evaluateCapacity_(
  text,
  requestedLitres
) {

  text =
    normalize_(
      text
    );


  const values =
    [];


  const regex =
    /(\d+(?:\.\d+)?)\s*(?:l|lt|lts|ltr|ltrs|liter|liters|litre|litres)\b/gi;


  let match;


  while (
    (
      match =
        regex.exec(
          text
        )
    ) !== null
  ) {

    values.push(
      Number(
        match[1]
      )
    );

  }


  if (
    values.includes(
      requestedLitres
    )
  ) {

    return 'exact';

  }


  if (
    values.length > 0
  ) {

    return 'different';

  }


  return '';

}


/************************************************************
 * TANK COUNT
 ************************************************************/

function getTankCountInfo_(
  text
) {

  text =
    normalize_(
      text
    );


  const counts =
    [];


  let match;


  const regex =
    /\b(\d+)\s*[- ]?tanks?\b/gi;


  while (
    (
      match =
        regex.exec(
          text
        )
    ) !== null
  ) {

    counts.push(
      Number(
        match[1]
      )
    );

  }


  if (
    text.includes(
      'single tank'
    )
  ) {

    counts.push(
      1
    );

  }


  if (
    text.includes(
      'double tank'
    ) ||

    text.includes(
      'dual tank'
    )
  ) {

    counts.push(
      2
    );

  }


  const xRegex =
    /\b(\d+)\s*x\s*\d+(?:\.\d+)?\s*(?:l|lt|lts|ltr)\b/gi;


  while (
    (
      match =
        xRegex.exec(
          text
        )
    ) !== null
  ) {

    counts.push(
      Number(
        match[1]
      )
    );

  }


  return {

    found:
      counts.length > 0,

    counts:
      [
        ...new Set(
          counts
        )
      ]

  };

}


function matchesTankCount_(
  text,
  count
) {

  const info =
    getTankCountInfo_(
      text
    );


  return (
    info.found &&
    info.counts.includes(
      count
    )
  );

}


/************************************************************
 * BASKET COUNT
 ************************************************************/

function getBasketCountInfo_(
  text
) {

  text =
    normalize_(
      text
    );


  const counts =
    [];


  let match;


  const regex =
    /\b(\d+)\s*[- ]?baskets?\b/gi;


  while (
    (
      match =
        regex.exec(
          text
        )
    ) !== null
  ) {

    counts.push(
      Number(
        match[1]
      )
    );

  }


  if (
    text.includes(
      'single basket'
    )
  ) {

    counts.push(
      1
    );

  }


  if (
    text.includes(
      'double basket'
    ) ||

    text.includes(
      'dual basket'
    )
  ) {

    counts.push(
      2
    );

  }


  return {

    found:
      counts.length > 0,

    counts:
      [
        ...new Set(
          counts
        )
      ]

  };

}


function matchesBasketCount_(
  text,
  count
) {

  const info =
    getBasketCountInfo_(
      text
    );


  return (
    info.found &&
    info.counts.includes(
      count
    )
  );

}


/************************************************************
 * POWER
 ************************************************************/

function powerMatches_(
  source,
  requested
) {

  const sourceText =
    normalize_(
      source
    );


  const requestedText =
    normalize_(
      requested
    );


  if (
    requestedText ===
    'gas'
  ) {

    return (
      sourceText.includes(
        'gas'
      ) ||

      sourceText.includes(
        'lpg'
      )
    );

  }


  if (
    requestedText ===
    'electricity'
  ) {

    return sourceText.includes(
      'electric'
    );

  }


  return (
    sourceText ===
    requestedText
  );

}


/************************************************************
 * STATUS
 ************************************************************/

function getStatus_(
  name
) {

  name =
    String(
      name || ''
    );


  const statuses =
    [

      'ห้ามขายให้ขายรุ่นเก่าก่อน',

      'เลิกสั่ง',

      'เลิกผลิต',

      'ห้ามสั่ง',

      'ห้ามขาย'

    ];


  for (
    const status
    of statuses
  ) {

    if (
      name.includes(
        status
      )
    ) {

      return status;

    }

  }


  return '';

}


/************************************************************
 * SORT
 ************************************************************/

function sortProducts_(
  a,
  b
) {

  const stockA =
    number_(
      a.totalStock
    );


  const stockB =
    number_(
      b.totalStock
    );


  const incomingA =
    number_(
      a.incoming
    );


  const incomingB =
    number_(
      b.incoming
    );


  const totalA =
    stockA +
    incomingA;


  const totalB =
    stockB +
    incomingB;


  if (
    totalA !== totalB
  ) {

    return (
      totalB -
      totalA
    );

  }


  if (
    totalA === 0 &&
    totalB === 0
  ) {

    return modelForSort_(
      a
    )
      .localeCompare(

        modelForSort_(
          b
        ),

        'en',

        {

          numeric:
            true,

          sensitivity:
            'base'

        }

      );

  }


  if (
    stockA !== stockB
  ) {

    return (
      stockB -
      stockA
    );

  }


  if (
    incomingA !== incomingB
  ) {

    return (
      incomingB -
      incomingA
    );

  }


  return modelForSort_(
    a
  )
    .localeCompare(

      modelForSort_(
        b
      ),

      'en',

      {

        numeric:
          true,

        sensitivity:
          'base'

      }

    );

}


/************************************************************
 * MODEL FOR SORT
 ************************************************************/

function modelForSort_(
  product
) {

  return String(

    product.sku ||

    product.goodCode ||

    ''

  )
    .trim()
    .toUpperCase();

}


/************************************************************
 * BASIC HELPERS
 ************************************************************/

function tokenize_(
  value
) {

  return normalize_(
    value
  )
    .split(
      /\s+/
    )
    .map(
      clean_
    )
    .filter(
      word =>
        word.length >= 2
    );

}


function normalize_(
  value
) {

  return String(
    value || ''
  )
    .toLowerCase()
    .replace(
      /×/g,
      'x'
    )
    .replace(
      /–/g,
      '-'
    )
    .replace(
      /—/g,
      '-'
    )
    .replace(
      /\s+/g,
      ' '
    )
    .trim();

}


function clean_(
  value
) {

  if (
    value === null ||
    value === undefined
  ) {

    return '';

  }


  return String(
    value
  )
    .trim();

}


function number_(
  value
) {

  if (
    value === '' ||
    value === null ||
    value === undefined
  ) {

    return 0;

  }


  const n =
    Number(
      String(
        value
      )
        .replace(
          /,/g,
          ''
        )
    );


  return isNaN(
    n
  )
    ? 0
    : n;

}


function escapeHtmlServer_(
  value
) {

  return String(
    value || ''
  )
    .replace(
      /&/g,
      '&amp;'
    )
    .replace(
      /</g,
      '&lt;'
    )
    .replace(
      />/g,
      '&gt;'
    )
    .replace(
      /"/g,
      '&quot;'
    )
    .replace(
      /'/g,
      '&#039;'
    );

}


/************************************************************
 * BUILD SEARCH INDEX A:Y
 ************************************************************/

function buildSearchIndex() {

  const ss =
    SpreadsheetApp.openById(
      CONFIG.SPREADSHEET_ID
    );


  const source =
    ss.getSheetByName(
      CONFIG.SOURCE_SHEET
    );


  if (!source) {

    throw new Error(
      'Sheet not found: ' +
      CONFIG.SOURCE_SHEET
    );

  }


  const lastRow =
    source.getLastRow();


  const lastCol =
    source.getLastColumn();


  if (
    lastRow < 2 ||
    lastCol < 1
  ) {

    throw new Error(
      'No product data found.'
    );

  }


  /**********************************************************
   * SOURCE HEADERS
   **********************************************************/

  const sourceHeaders =
    source
      .getRange(
        1,
        1,
        1,
        lastCol
      )
      .getDisplayValues()[0]
      .map(
        clean_
      );


  const sourceHeaderMap =
    {};


  sourceHeaders
    .forEach(
      function(
        header,
        i
      ) {

        sourceHeaderMap[
          normalize_(
            header
          )
        ] = i;

      }
    );


  const sourceData =
    source
      .getRange(
        2,
        1,
        lastRow - 1,
        lastCol
      )
      .getValues();


  /**********************************************************
   * SEARCH INDEX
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
   * PRESERVE EXISTING SEARCH INDEX BY GoodID
   **********************************************************/

  const existingById =
    {};


  const existingLastRow =
    index.getLastRow();


  const existingLastCol =
    index.getLastColumn();


  if (
    existingLastRow >= 2 &&
    existingLastCol >= 1
  ) {

    const existingHeaders =
      index
        .getRange(
          1,
          1,
          1,
          existingLastCol
        )
        .getDisplayValues()[0]
        .map(
          clean_
        );


    const existingHeaderMap =
      {};


    existingHeaders
      .forEach(
        function(
          header,
          i
        ) {

          existingHeaderMap[
            normalize_(
              header
            )
          ] = i;

        }
      );


    const goodIdCol =
      existingHeaderMap[
        normalize_(
          'GoodID'
        )
      ];


    if (
      goodIdCol !==
      undefined
    ) {

      const existingData =
        index
          .getRange(

            2,

            1,

            existingLastRow - 1,

            existingLastCol

          )
          .getValues();


      existingData
        .forEach(
          function(row) {

            const id =
              clean_(
                row[
                  goodIdCol
                ]
              );


            if (!id) {

              return;

            }


            const obj =
              {};


            existingHeaders
              .forEach(
                function(
                  header,
                  i
                ) {

                  obj[
                    normalize_(
                      header
                    )
                  ] =
                    row[i];

                }
              );


            existingById[
              id
            ] =
              obj;

          }
        );

    }

  }


  /**********************************************************
   * VALUE BY HEADER
   **********************************************************/

  function sourceValue_(
    row,
    header,
    existingObj
  ) {

    const key =
      normalize_(
        header
      );


    const idx =
      sourceHeaderMap[
        key
      ];


    if (
      idx !== undefined
    ) {

      return row[
        idx
      ];

    }


    return (
      existingObj &&
      Object
        .prototype
        .hasOwnProperty
        .call(
          existingObj,
          key
        )
    )
      ? existingObj[
          key
        ]
      : '';

  }


  /**********************************************************
   * BUILD INDEX
   **********************************************************/

  const output =
    [];


  for (
    let i = 0;
    i < sourceData.length;
    i++
  ) {

    const row =
      sourceData[i];


    const goodIdIndex =
      sourceHeaderMap[
        normalize_(
          'GoodID'
        )
      ];


    const goodId =
      goodIdIndex !== undefined
        ? clean_(
            row[
              goodIdIndex
            ]
          )
        : '';


    if (!goodId) {

      continue;

    }


    const old =
      existingById[
        goodId
      ] ||
      {};


    const goodCode =
      clean_(
        sourceValue_(
          row,
          'GoodCode',
          old
        )
      );


    const goodName =
      clean_(
        sourceValue_(
          row,
          'GoodName1',
          old
        )
      );


    const price =
      number_(
        sourceValue_(
          row,
          'ราคาสินค้า',
          old
        )
      );


    const brand =
      clean_(
        sourceValue_(
          row,
          'ยี่ห้อ',
          old
        )
      );


    const productType =
      clean_(
        sourceValue_(
          row,
          'Product Type',
          old
        )
      );


    const powerType =
      clean_(
        sourceValue_(
          row,
          'Power Type',
          old
        )
      );


    const category1 =
      clean_(
        sourceValue_(
          row,
          'Category1',
          old
        )
      );


    const category2 =
      clean_(
        sourceValue_(
          row,
          'Category2',
          old
        )
      );


    const totalStock =
      number_(
        sourceValue_(
          row,
          'Total Stock',
          old
        )
      );


    const incoming =
      number_(
        sourceValue_(
          row,
          'จำนวนสินค้ากำลังเข้าทั้งหมด',
          old
        )
      );


    const url =
      clean_(
        sourceValue_(
          row,
          'url',
          old
        )
      );


    const image =
      clean_(
        sourceValue_(
          row,
          'link image',
          old
        )
      );


    const title =
      clean_(
        sourceValue_(
          row,
          'title',
          old
        )
      );


    const features =
      clean_(
        sourceValue_(
          row,
          'Features and Specifications',
          old
        )
      );


    const mainCategory =
      clean_(
        sourceValue_(
          row,
          'Main Category',
          old
        )
      );


    const subCategory =
      clean_(
        sourceValue_(
          row,
          'Sub Category',
          old
        )
      );


    const stockNI =
      number_(
        sourceValue_(
          row,
          'Stock NI',
          old
        )
      );


    const stockSH =
      number_(
        sourceValue_(
          row,
          'Stock SH',
          old
        )
      );


    const stockPK =
      number_(
        sourceValue_(
          row,
          'Stock PK',
          old
        )
      );


    const stockSM =
      number_(
        sourceValue_(
          row,
          'Stock SM',
          old
        )
      );


    const stock04 =
      number_(
        sourceValue_(
          row,
          'Stock 04',
          old
        )
      );


    const now =
      sourceValue_(
        row,
        'Now',
        old
      );


    /********************************************************
     * SEARCH TEXT
     ********************************************************/

    const searchText =
      normalize_(
        [

          goodCode,

          goodName,

          brand,

          productType,

          powerType,

          category1,

          category2,

          title,

          features,

          mainCategory,

          subCategory

        ].join(' ')
      );


    /********************************************************
     * PRESERVE THAI SEARCH
     ********************************************************/

    const searchTextThai =
      clean_(

        old[
          normalize_(
            'SearchText_Thai'
          )
        ] ||

        sourceValue_(
          row,
          'SearchText_Thai',
          old
        )

      );


    output.push([

      goodId,

      goodCode,

      goodName,

      price,

      brand,

      productType,

      powerType,

      category1,

      category2,

      totalStock,

      incoming,

      url,

      image,

      title,

      features,

      mainCategory,

      subCategory,

      stockNI,

      stockSH,

      stockPK,

      stockSM,

      stock04,

      now,

      searchText,

      searchTextThai

    ]);

  }


  /**********************************************************
   * SORT SEARCH INDEX
   *
   * 1. Category2
   * 2. Product Type
   * 3. GoodCode
   **********************************************************/

  output.sort(
    function(
      a,
      b
    ) {

      const categoryCompare =
        String(
          a[8] || ''
        )
          .localeCompare(

            String(
              b[8] || ''
            ),

            'en',

            {

              numeric:
                true,

              sensitivity:
                'base'

            }

          );


      if (
        categoryCompare !== 0
      ) {

        return categoryCompare;

      }


      const typeCompare =
        String(
          a[5] || ''
        )
          .localeCompare(

            String(
              b[5] || ''
            ),

            'en',

            {

              numeric:
                true,

              sensitivity:
                'base'

            }

          );


      if (
        typeCompare !== 0
      ) {

        return typeCompare;

      }


      return String(
        a[1] || ''
      )
        .localeCompare(

          String(
            b[1] || ''
          ),

          'en',

          {

            numeric:
              true,

            sensitivity:
              'base'

          }

        );

    }
  );


  /**********************************************************
   * CLEAR A:Y
   **********************************************************/

  const rowsToClear =
    Math.max(

      index.getLastRow(),

      output.length + 1

    );


  if (
    rowsToClear > 0
  ) {

    index
      .getRange(

        1,

        1,

        rowsToClear,

        CONFIG.SEARCH_INDEX_COLS

      )
      .clearContent();

  }


  /**********************************************************
   * WRITE HEADERS
   **********************************************************/

  index
    .getRange(

      1,

      1,

      1,

      CONFIG.SEARCH_INDEX_COLS

    )
    .setValues([
      SEARCH_HEADERS
    ]);


  /**********************************************************
   * WRITE DATA
   **********************************************************/

  if (
    output.length > 0
  ) {

    index
      .getRange(

        2,

        1,

        output.length,

        CONFIG.SEARCH_INDEX_COLS

      )
      .setValues(
        output
      );

  }


  index.setFrozenRows(
    1
  );


  index
    .getRange(

      1,

      1,

      1,

      CONFIG.SEARCH_INDEX_COLS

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
  }


  SpreadsheetApp.flush();


  Logger.log(
    'search_index updated. Rows: ' +
    output.length
  );


  Logger.log(
    'search_index structure: A:Y'
  );


  Logger.log(
    'SearchText_Thai preserved; no Gemini formula created.'
  );

}


/************************************************************
 * LAST UPDATED
 ************************************************************/

function getLastUpdated(
  sessionToken
) {

  requireAuthorizedUser_(
    sessionToken
  );


  const ss =
    SpreadsheetApp.openById(
      CONFIG.SPREADSHEET_ID
    );


  const sheet =
    ss.getSheetByName(
      CONFIG.SEARCH_SHEET
    );


  if (!sheet) {

    return '';

  }


  return sheet
    .getRange('W2')
    .getDisplayValue();

}
function authorizeAppOnce() {
  UrlFetchApp.fetch('https://www.google.com');
  SpreadsheetApp.openById(CONFIG.SPREADSHEET_ID).getName();
}