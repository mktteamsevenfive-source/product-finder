/************************************************************
 * DAILY SYNC TO SUPABASE (วางใน Google Apps Script)
 * 
 * วิธีใช้งาน:
 * 1. นำโค้ดนี้ไปวางใน Google Apps Script (ไฟล์ใหม่ เช่น SyncSupabase.gs)
 * 2. คลิกเมนู "Triggers" (ไอคอนนาฬิกา ⏰ ด้านซ้าย)
 * 3. กด "+ Add Trigger"
 *    - Choose which function to run: syncWinspeedToSupabaseDaily
 *    - Select event source: Time-driven
 *    - Select type of time based trigger: Day timer
 *    - Select time of day: เช่น 01:00 to 02:00
 * 4. กด Save
 ************************************************************/

const SUPABASE_SYNC_CONFIG = {
  SUPABASE_URL: 'https://bvvpteoohksaefghuvfa.supabase.co',
  SPREADSHEET_ID: '11_sW7X_HX37Wc89PAOQpXMDtEdKL8I10mvnoOwaFK_Y',
  SHEET_NAME: 'winspeed_data',
  USER_SHEET_NAME: 'user',
  BATCH_SIZE: 100,
  PARALLEL_BATCHES: 4,
  MIN_BATCH_SIZE: 25,
  MAX_RUN_MS: 270000
};

// Apps Script invokes this global entry point from its configured trigger.
function syncWinspeedToSupabaseDaily() {
  cancelWinspeedSyncContinuation_();
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) {
    Logger.log('Winspeed sync is already running; this invocation will exit.');
    return;
  }
  try {
    syncWinspeedToSupabaseDailyLocked_();
  } finally {
    lock.releaseLock();
  }
}

// Apps Script invokes this global entry point from a one-time trigger.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
function resumeWinspeedSync() {
  syncWinspeedToSupabaseDaily();
}

function cancelWinspeedSyncContinuation_() {
  const scriptProperties = PropertiesService.getScriptProperties();
  const triggerId = scriptProperties.getProperty('WINSPEED_SYNC_CONTINUATION_TRIGGER');
  if (!triggerId) return;

  const trigger = ScriptApp.getProjectTriggers().find(function(item) {
    return item.getUniqueId() === triggerId;
  });
  if (trigger) ScriptApp.deleteTrigger(trigger);
  scriptProperties.deleteProperty('WINSPEED_SYNC_CONTINUATION_TRIGGER');
}

function scheduleWinspeedSyncContinuation_() {
  const scriptProperties = PropertiesService.getScriptProperties();
  if (scriptProperties.getProperty('WINSPEED_SYNC_CONTINUATION_TRIGGER')) return;

  const trigger = ScriptApp.newTrigger('resumeWinspeedSync')
    .timeBased()
    .after(60 * 1000)
    .create();
  scriptProperties.setProperty('WINSPEED_SYNC_CONTINUATION_TRIGGER', trigger.getUniqueId());
}

function syncWinspeedToSupabaseDailyLocked_() {
  const runStartedAt = Date.now();
  const ss = SpreadsheetApp.openById(SUPABASE_SYNC_CONFIG.SPREADSHEET_ID);
  const sheet = ss.getSheetByName(SUPABASE_SYNC_CONFIG.SHEET_NAME);
  
  if (!sheet) {
    throw new Error('Sheet not found: ' + SUPABASE_SYNC_CONFIG.SHEET_NAME);
  }

  const lastRow = sheet.getLastRow();
  if (lastRow < 2) {
    Logger.log('No data found to sync.');
    return;
  }

  Logger.log('Reading ' + (lastRow - 1) + ' rows from ' + SUPABASE_SYNC_CONFIG.SHEET_NAME + '...');
  // อ่าน A:Y (25 คอลัมน์)
  const data = sheet.getRange(2, 1, lastRow - 1, 25).getValues();

  const records = [];
  const seenGoodIds = Object.create(null);
  const duplicateGoodIds = Object.create(null);
  let duplicateRowCount = 0;
  const productSyncTimestamp = new Date().toISOString();
  for (let i = 0; i < data.length; i++) {
    const row = data[i];
    const goodId = Number(row[0]);
    if (!goodId || isNaN(goodId)) continue;

    // Keep the first row for each GoodID so one upsert request never contains
    // the same conflict key twice. PostgreSQL rejects the entire batch otherwise.
    if (Object.prototype.hasOwnProperty.call(seenGoodIds, goodId)) {
      duplicateRowCount++;
      duplicateGoodIds[goodId] = true;
      continue;
    }
    seenGoodIds[goodId] = true;

    const goodCode = String(row[1] || '').trim();
    const goodName = String(row[2] || '').trim();
    const price = Number(row[3]) || 0;
    const brand = String(row[4] || '').trim();
    const productType = String(row[5] || '').trim();
    const powerType = String(row[6] || '').trim();
    const category1 = String(row[7] || '').trim();
    const category2 = String(row[8] || '').trim();
    const totalStock = Number(row[9]) || 0;
    const incoming = Number(row[10]) || 0;
    const url = String(row[11] || '').trim();
    const image = String(row[12] || '').trim();
    const title = String(row[13] || '').trim();
    const features = String(row[14] || '').trim();
    const mainCategory = String(row[15] || '').trim();
    const subCategory = String(row[16] || '').trim();
    const stockNI = Number(row[17]) || 0;
    const stockSH = Number(row[18]) || 0;
    const stockPK = Number(row[19]) || 0;
    const stockSM = Number(row[20]) || 0;
    const stock04 = Number(row[21]) || 0;
    const now = String(row[22] || '').trim();

    const generatedSearchText = [
      goodCode, goodName, brand, productType, powerType,
      category1, category2, title, features, mainCategory, subCategory
    ].filter(Boolean).join(' ').toLowerCase();
    const searchText = String(row[23] || generatedSearchText).trim().toLowerCase();
    const searchTextThai = String(row[24] || '').trim().toLowerCase();

    records.push({
      good_id: goodId,
      good_code: goodCode,
      good_name: goodName,
      price: price,
      brand: brand,
      product_type: productType,
      power_type: powerType,
      category1: category1,
      category2: category2,
      total_stock: totalStock,
      incoming: incoming,
      url: url,
      image: image,
      title: title,
      features: features,
      main_category: mainCategory,
      sub_category: subCategory,
      stock_ni: stockNI,
      stock_sh: stockSH,
      stock_pk: stockPK,
      stock_sm: stockSM,
      stock_04: stock04,
      now: now,
      search_text: searchText,
      search_text_thai: searchTextThai,
      updated_at: productSyncTimestamp
    });
  }

  if (duplicateRowCount > 0) {
    const duplicateIds = Object.keys(duplicateGoodIds);
    const preview = duplicateIds.slice(0, 20).join(', ');
    Logger.log(
      'Skipped ' + duplicateRowCount + ' duplicate rows across ' +
      duplicateIds.length + ' GoodIDs. Kept the first row for each GoodID.' +
      (preview ? ' Duplicate GoodIDs (first 20): ' + preview : '')
    );
  }

  Logger.log('Parsed ' + records.length + ' valid records. Starting batch upload to Supabase...');
  if (records.length === 0) {
    throw new Error('No valid product records parsed; refusing to sync an empty catalog.');
  }

  const serviceRoleKey = PropertiesService.getScriptProperties().getProperty('SUPABASE_SERVICE_ROLE_KEY');
  if (!serviceRoleKey) {
    throw new Error('Set SUPABASE_SERVICE_ROLE_KEY in Apps Script project properties.');
  }
  const scriptProperties = PropertiesService.getScriptProperties();
  const checkpointKey = 'SUPABASE_PRODUCT_SYNC_CHECKPOINT';
  let checkpoint;
  try {
    checkpoint = JSON.parse(scriptProperties.getProperty(checkpointKey) || 'null');
  } catch (err) {
    Logger.log('Ignoring invalid sync checkpoint: ' + err.message);
  }
  if (!checkpoint || checkpoint.recordCount !== records.length || checkpoint.lastRow !== lastRow) {
    checkpoint = { syncRunId: Utilities.getUuid(), recordCount: records.length, lastRow: lastRow, nextOffset: 0 };
    scriptProperties.setProperty(checkpointKey, JSON.stringify(checkpoint));
  } else {
    Logger.log('Resuming prior sync at record ' + checkpoint.nextOffset + ' / ' + records.length);
  }
  const syncRunId = checkpoint.syncRunId;
  records.forEach(function(record) {
    record.sync_source = 'winspeed_data';
    record.sync_run_id = syncRunId;
  });

  const endpoint = SUPABASE_SYNC_CONFIG.SUPABASE_URL + '/rest/v1/products';
  const headers = {
    'apikey': serviceRoleKey,
    'Authorization': 'Bearer ' + serviceRoleKey,
    'Content-Type': 'application/json',
    'Prefer': 'resolution=merge-duplicates,return=minimal'
  };

  const batchSize = SUPABASE_SYNC_CONFIG.BATCH_SIZE;
  let successCount = 0;
  const upsertEndpoint = endpoint + '?on_conflict=good_id';

  const batches = [];
  for (let i = checkpoint.nextOffset; i < records.length; i += batchSize) {
    batches.push({
      offset: i,
      records: records.slice(i, i + batchSize)
    });
  }

  // Moderate concurrency avoids overloading Supabase. Failed batches are
  // retried at smaller sizes to work around statement timeouts.
  const parallelBatches = SUPABASE_SYNC_CONFIG.PARALLEL_BATCHES;
  for (let groupStart = 0; groupStart < batches.length; groupStart += parallelBatches) {
    const groupBatches = batches.slice(groupStart, groupStart + parallelBatches);
    let pending = groupBatches;

    for (let attempt = 1; attempt <= 3 && pending.length > 0; attempt++) {
      try {
        const requests = pending.map(function(batch) {
          return {
            url: upsertEndpoint,
            method: 'post',
            headers: headers,
            payload: JSON.stringify(batch.records),
            muteHttpExceptions: true
          };
        });
        const responses = UrlFetchApp.fetchAll(requests);
        const failed = [];

        responses.forEach(function(response, index) {
          const batch = pending[index];
          const statusCode = response.getResponseCode();
          if (statusCode >= 200 && statusCode < 300) {
            successCount += batch.records.length;
          } else {
            failed.push(batch);
            Logger.log(
              'Batch ' + batch.offset + ' attempt ' + attempt + ': HTTP ' +
              statusCode + ' - ' + response.getContentText()
            );
          }
        });
        pending = failed;
      } catch (err) {
        Logger.log('Parallel group attempt ' + attempt + ' failed: ' + err.message);
      }

      if (pending.length > 0 && attempt < 3) Utilities.sleep(1000 * attempt);
    }

    if (pending.length > 0) {
      pending.forEach(function(batch) {
        successCount += syncProductBatchWithSplit(
          upsertEndpoint,
          headers,
          batch.records,
          batch.offset,
          SUPABASE_SYNC_CONFIG.MIN_BATCH_SIZE
        );
      });
    }

    const lastBatch = groupBatches[groupBatches.length - 1];
    const completedOffset = lastBatch.offset + lastBatch.records.length;
    checkpoint.nextOffset = completedOffset;
    scriptProperties.setProperty(checkpointKey, JSON.stringify(checkpoint));
    Logger.log('Synced: ' + completedOffset + ' / ' + records.length);

    if (Date.now() - runStartedAt >= SUPABASE_SYNC_CONFIG.MAX_RUN_MS && completedOffset < records.length) {
      scheduleWinspeedSyncContinuation_();
      Logger.log('Paused safely at record ' + completedOffset + '. A continuation run is scheduled in about 1 minute.');
      return;
    }
  }

  if (PropertiesService.getScriptProperties().getProperty('PRUNE_STALE_PRODUCTS') === 'true') {
    const cleanupParams = new URLSearchParams({
      sync_source: 'eq.winspeed_data',
      or: '(sync_run_id.is.null,sync_run_id.neq.' + syncRunId + ')'
    });
    const cleanupResponse = UrlFetchApp.fetch(endpoint + '?' + cleanupParams.toString(), {
      method: 'delete',
      headers: headers,
      muteHttpExceptions: true
    });
    const cleanupStatus = cleanupResponse.getResponseCode();
    if (cleanupStatus < 200 || cleanupStatus >= 300) {
      throw new Error('All batches synced, but stale-row cleanup failed: HTTP ' + cleanupStatus + ' - ' + cleanupResponse.getContentText());
    }
    Logger.log('Removed stale Winspeed rows from previous completed syncs.');
  }

  scriptProperties.deleteProperty(checkpointKey);
  Logger.log('Daily sync completed. Total synced: ' + successCount);
  // The daily product sync already holds the script lock.
  syncUsersToSupabaseLocked_();
}

function syncProductBatchWithSplit(endpoint, headers, records, offset, minimumBatchSize) {
  let lastError = '';
  let statementTimedOut = false;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const response = UrlFetchApp.fetch(endpoint, {
        method: 'post',
        headers: headers,
        payload: JSON.stringify(records),
        muteHttpExceptions: true
      });
      const statusCode = response.getResponseCode();
      if (statusCode >= 200 && statusCode < 300) return records.length;

      const responseText = response.getContentText();
      lastError = 'HTTP ' + statusCode + ' - ' + responseText;
      Logger.log('Batch ' + offset + ' (' + records.length + ' rows) attempt ' + attempt + ': ' + lastError);
      if (responseText.indexOf('statement timeout') === -1) break;
      statementTimedOut = true;
    } catch (err) {
      lastError = err.message;
      Logger.log('Batch ' + offset + ' attempt ' + attempt + ' failed: ' + lastError);
    }
    if (attempt < 3) Utilities.sleep(1000 * attempt);
  }

  if (records.length <= minimumBatchSize) {
    throw new Error('Sync aborted at batch ' + offset + ': ' + lastError);
  }
  if (!statementTimedOut) {
    throw new Error('Sync aborted at batch ' + offset + ': ' + lastError);
  }

  const midpoint = Math.floor(records.length / 2);
  Logger.log('Splitting timed-out batch at ' + offset + ' into smaller requests.');
  const firstCount = syncProductBatchWithSplit(
    endpoint, headers, records.slice(0, midpoint), offset, minimumBatchSize
  );
  const secondCount = syncProductBatchWithSplit(
    endpoint, headers, records.slice(midpoint), offset + midpoint, minimumBatchSize
  );
  return firstCount + secondCount;
}

function getUserSpreadsheet_() {
  // In a script bound to a Sheet, use that Sheet instead of a stale hardcoded ID.
  return SpreadsheetApp.getActiveSpreadsheet() ||
    SpreadsheetApp.openById(SUPABASE_SYNC_CONFIG.SPREADSHEET_ID);
}

function syncUsersToSupabase() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) {
    Logger.log('User sync is already running; this invocation will exit.');
    return;
  }
  try {
    syncUsersToSupabaseLocked_();
  } finally {
    lock.releaseLock();
  }
}

function syncUsersToSupabaseLocked_() {
  const ss = getUserSpreadsheet_();
  const sheet = ss.getSheetByName(SUPABASE_SYNC_CONFIG.USER_SHEET_NAME);
  if (!sheet) throw new Error('Sheet not found: ' + SUPABASE_SYNC_CONFIG.USER_SHEET_NAME);

  Logger.log('User source spreadsheet=' + ss.getName() + ', id=' + ss.getId() +
    ', sheet=' + sheet.getName());

  const lastRow = sheet.getLastRow();
  const values = lastRow > 1 ? sheet.getRange(2, 1, lastRow - 1, 4).getValues() : [];
  const usersByEmail = {};
  values.forEach(function(row) {
    const email = String(row[2] || '').trim().toLowerCase();
    if (!email || email.indexOf('@') < 1) return;
    usersByEmail[email] = {
      email: email,
      name: String(row[0] || '').trim(),
      empcode: String(row[1] || '').trim(),
      working_status: String(row[3] || '').trim().toLowerCase(),
      updated_at: new Date().toISOString()
    };
  });

  const records = Object.keys(usersByEmail).map(function(email) { return usersByEmail[email]; });
  if (!records.length) throw new Error('No valid users found; refusing to clear the allowlist.');

  const serviceRoleKey = PropertiesService.getScriptProperties().getProperty('SUPABASE_SERVICE_ROLE_KEY');
  if (!serviceRoleKey) throw new Error('Set SUPABASE_SERVICE_ROLE_KEY in Apps Script project properties.');

  const syncRunId = Utilities.getUuid();
  records.forEach(function(record) { record.sync_run_id = syncRunId; });
  const endpoint = SUPABASE_SYNC_CONFIG.SUPABASE_URL + '/rest/v1/app_users';
  const headers = {
    apikey: serviceRoleKey,
    Authorization: 'Bearer ' + serviceRoleKey,
    'Content-Type': 'application/json',
    Prefer: 'resolution=merge-duplicates,return=minimal'
  };

  const response = UrlFetchApp.fetch(endpoint + '?on_conflict=email', {
    method: 'post',
    headers: headers,
    payload: JSON.stringify(records),
    muteHttpExceptions: true
  });
  if (response.getResponseCode() < 200 || response.getResponseCode() >= 300) {
    throw new Error('User sync failed: HTTP ' + response.getResponseCode() + ' - ' + response.getContentText());
  }

  const cleanup = UrlFetchApp.fetch(endpoint + '?sync_run_id=neq.' + encodeURIComponent(syncRunId), {
    method: 'delete',
    headers: headers,
    muteHttpExceptions: true
  });
  if (cleanup.getResponseCode() < 200 || cleanup.getResponseCode() >= 300) {
    throw new Error('User cleanup failed: HTTP ' + cleanup.getResponseCode() + ' - ' + cleanup.getContentText());
  }

  Logger.log('User allowlist synced: ' + records.length);
}

// Read-only check for a user in the configured sheet and Supabase project.
function checkTestUserSync() {
  const email = 'test@gmail.com';
  const ss = getUserSpreadsheet_();
  const sheet = ss.getSheetByName(SUPABASE_SYNC_CONFIG.USER_SHEET_NAME);
  if (!sheet) throw new Error('Sheet not found: ' + SUPABASE_SYNC_CONFIG.USER_SHEET_NAME);

  const lastRow = sheet.getLastRow();
  const values = lastRow > 1 ? sheet.getRange(2, 1, lastRow - 1, 4).getValues() : [];
  const matchingRows = [];
  values.forEach(function(row, index) {
    if (String(row[2] || '').trim().toLowerCase() === email) matchingRows.push(index + 2);
  });
  Logger.log('Sheet=' + SUPABASE_SYNC_CONFIG.USER_SHEET_NAME +
    ', spreadsheetName=' + ss.getName() + ', spreadsheetId=' + ss.getId() +
    ', lastRow=' + lastRow + ', email=' + email +
    ', matchingRows=' + JSON.stringify(matchingRows));

  const key = PropertiesService.getScriptProperties().getProperty('SUPABASE_SERVICE_ROLE_KEY');
  if (!key) throw new Error('Set SUPABASE_SERVICE_ROLE_KEY in Apps Script project properties.');
  const headers = { apikey: key };
  if (key.indexOf('eyJ') === 0) headers.Authorization = 'Bearer ' + key;
  const endpoint = SUPABASE_SYNC_CONFIG.SUPABASE_URL +
    '/rest/v1/app_users?select=email,name,working_status,updated_at&email=eq.' + encodeURIComponent(email);
  const response = UrlFetchApp.fetch(endpoint, {
    method: 'get', headers: headers, muteHttpExceptions: true
  });
  Logger.log('Supabase=' + SUPABASE_SYNC_CONFIG.SUPABASE_URL +
    ', HTTP=' + response.getResponseCode() +
    ', result=' + response.getContentText());
}
