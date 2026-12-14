import config from './config';

const BASE_URL = config.BASE_URL.replace(/\/+$/, '');
const API_URL = `${BASE_URL}/timesheets`;

const getAuthHeaders = (hasBody) => {
  const headers = { Accept: 'application/json' };
  const token = localStorage.getItem('authToken');
  if (token) headers.Authorization = `Bearer ${token}`;
  if (hasBody) headers['Content-Type'] = 'application/json';
  return headers;
};

const formatApiMessage = (message) => {
  if (typeof message === 'string') return message;
  if (Array.isArray(message)) {
    return message.map((item) => {
      if (!item || typeof item !== 'object') return String(item);
      const location = Array.isArray(item.loc) ? item.loc.join('.') : '';
      const detail = item.msg || item.message || item.error;
      return [location, detail].filter(Boolean).join(': ') || JSON.stringify(item);
    }).join('; ');
  }
  if (message && typeof message === 'object') return JSON.stringify(message);
  return message === undefined || message === null ? '' : String(message);
};

const request = async (path = '', options = {}, baseUrl = API_URL, resource = 'Timesheets') => {
  const response = await fetch(`${baseUrl}${path}`, {
    ...options,
    headers: {
      ...getAuthHeaders(options.body !== undefined),
      ...options.headers
    }
  });
  const responseText = await response.text();
  let responseBody = null;

  if (responseText) {
    try {
      responseBody = JSON.parse(responseText);
    } catch {
      responseBody = responseText;
    }
  }

  if (!response.ok) {
    const apiMessage = formatApiMessage(
      typeof responseBody === 'string'
        ? responseBody
        : responseBody?.detail || responseBody?.message || responseBody?.error
    );
    throw new Error(`${resource} API request failed (${response.status})${apiMessage ? `: ${apiMessage}` : '.'}`);
  }

  return responseBody;
};

const getValue = (record, ...keys) => {
  for (const key of keys) {
    if (record?.[key] !== undefined && record[key] !== null) return record[key];
  }
  return undefined;
};

const unwrapObject = (response) => response?.data || response?.timesheet || response;

const getTimesheetId = (record) =>
  getValue(record, 'timesheet_id', 'timesheetId', 'id');

const getRows = (response, collectionNames) => {
  if (Array.isArray(response)) return response;
  for (const key of collectionNames) {
    if (Array.isArray(response?.[key])) return response[key];
  }
  if (Array.isArray(response?.data)) return response.data;
  throw new Error('Timesheets API returned an unexpected list response.');
};

const parseEmbeddedEntries = (value) => {
  if (Array.isArray(value)) return value;
  if (typeof value === 'string') {
    try {
      const entries = JSON.parse(value);
      if (Array.isArray(entries)) return entries;
    } catch {
      throw new Error('Timesheet row contains invalid embedded daily entries.');
    }
    throw new Error('Timesheet row daily entries must be an array.');
  }
  return [];
};

const formatDateInput = (date) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

const weekdayColumnByDay = [
  'sunday_hours',
  'monday_hours',
  'tuesday_hours',
  'wednesday_hours',
  'thursday_hours',
  'friday_hours',
  'saturday_hours'
];

const getWeekDates = (weekStart) => {
  const start = new Date(`${weekStart}T00:00:00`);
  if (Number.isNaN(start.getTime())) {
    throw new Error('Timesheet week start date is invalid.');
  }
  return Array.from({ length: 7 }, (_, index) => {
    const date = new Date(start);
    date.setDate(start.getDate() + index);
    return formatDateInput(date);
  });
};

const createEmptyEntries = (weekStart) => {
  return getWeekDates(weekStart).map((date) => ({
    type: 'billable',
    hours: '',
    leaveType: '',
    nonBillableReason: '',
    date
  }));
};

const normalizeEntries = (entries, weekStart) => {
  const normalizedEntries = createEmptyEntries(weekStart);
  entries.forEach((entry, index) => {
    const entryDate = String(getValue(entry, 'entry_date', 'entryDate', 'date') || '');
    const date = entryDate.slice(0, 10) || normalizedEntries[index]?.date;
    const dateIndex = normalizedEntries.findIndex((day) => day.date === date);
    const targetIndex = dateIndex >= 0 ? dateIndex : index;
    if (targetIndex < 0 || targetIndex >= normalizedEntries.length) return;

    const hasLeaveType = getValue(entry, 'leave_type_id', 'leaveTypeId', 'leave_type', 'leaveType');
    const hasNonBillableType = getValue(entry, 'non_billable_id', 'nonBillableId');
    const type = String(
      getValue(entry, 'entry_type', 'entryType', 'type') ||
      (hasLeaveType ? 'leave' : hasNonBillableType ? 'non-billable' : 'billable')
    )
      .toLowerCase()
      .replace(/_/g, '-');
    const hours = getValue(entry, 'hours');
    normalizedEntries[targetIndex] = {
      ...normalizedEntries[targetIndex],
      type,
      hours: hours === undefined || hours === null ? '' : String(hours),
      leaveTypeId: getValue(entry, 'leave_type_id', 'leaveTypeId') || '',
      leaveType: getValue(entry, 'leave_type', 'leaveType', 'leave_type_id', 'leaveTypeId') || '',
      nonBillableId: getValue(entry, 'non_billable_id', 'nonBillableId') || '',
      nonBillableReason: getValue(
        entry,
        'non_billable_reason',
        'nonBillableReason'
      ) || '',
      date
    };
  });
  return normalizedEntries;
};

const normalizeTimesheet = (record, entries) => {
  const weekOf = String(getValue(
    record,
    'week_start_date',
    'weekStartDate',
    'week_start',
    'weekStart',
    'week_of',
    'weekOf'
  ) || '');
  const normalizedEntries = normalizeEntries(entries, weekOf);

  return {
    id: getTimesheetId(record),
    partyId: getValue(record, 'party_id', 'partyId') || '',
    employeeEmail: getValue(record, 'employee_email', 'employeeEmail') ||
      record?.employee?.email || '',
    employeeName: getValue(record, 'employee_name', 'employeeName') ||
      record?.employee?.name || '',
    project: getValue(record, 'project', 'project_name', 'projectName') || '',
    projectId: getValue(record, 'project_id', 'projectId') || '',
    weekOf,
    notes: getValue(record, 'summary', 'notes') || '',
    totalHours: normalizedEntries.reduce(
      (total, entry) => total + (Number(entry.hours) || 0),
      0
    ),
    submittedAt: getValue(record, 'created_date', 'createdDate', 'created_at', 'createdAt') || '',
    status: String(getValue(record, 'status') || 'pending').toLowerCase(),
    reviewedBy: getValue(record, 'reviewed_by', 'reviewedBy') || '',
    reviewedAt: getValue(record, 'reviewed_at', 'reviewedAt') || '',
    reviewNote: getValue(record, 'review_note', 'reviewNote') || '',
    entries: normalizedEntries
  };
};

export const getTimesheets = async () => {
  const response = await request('/');
  const records = getRows(response, ['timesheets', 'items']);
  return Promise.all(records.map(async (record) => {
    if (getTimesheetId(record) === undefined) {
      throw new Error('A timesheet in the API response is missing its ID.');
    }
    const leaveEntriesResponse = await request(
      `/${encodeURIComponent(getTimesheetId(record))}/leave-entries`
    );
    const leaveEntries = getRows(leaveEntriesResponse, ['leave_entries', 'entries', 'items']);
    const weekStart = String(getValue(
      record,
      'week_start_date',
      'weekStartDate',
      'week_start',
      'weekStart',
      'week_of',
      'weekOf'
    ) || '');
    const workEntries = getWeekDates(weekStart).map((date, index) => ({
      entry_date: date,
      entry_type: 'billable',
      hours: getValue(
        record,
        weekdayColumnByDay[new Date(`${date}T00:00:00`).getDay()]
      ) || 0
    }));
    return normalizeTimesheet(
      record,
      [...workEntries, ...parseEmbeddedEntries(record.entries), ...leaveEntries]
    );
  }));
};

export const getPartyId = async (userId) => {
  if (userId === undefined || userId === null || userId === '') {
    throw new Error('Cannot load the employee party without a user ID.');
  }

  const response = await request(
    `/party/party-by-user?user_id=${encodeURIComponent(userId)}`,
    {},
    BASE_URL,
    'Party'
  );
  const party = Array.isArray(response)
    ? response[0]
    : Array.isArray(response?.data)
      ? response.data[0]
      : response?.data || response?.party || response;
  const partyId = getValue(party, 'party_id', 'partyId', 'id');
  if (partyId === undefined || partyId === null || partyId === '') {
    throw new Error('Party API returned a record without a party ID.');
  }

  localStorage.setItem('partyId', String(partyId));
  return partyId;
};

export const getProjects = async () => {
  const response = await request('/projects', {}, BASE_URL, 'Projects');
  const records = getRows(response, ['projects', 'items']);
  return records.map((record) => {
    const id = getValue(record, 'project_id', 'projectId', 'id');
    const name = getValue(record, 'project_name', 'projectName', 'name', 'project');
    if (id === undefined || id === null || name === undefined || name === null) {
      throw new Error('A project in the API response is missing its ID or name.');
    }
    return { id: String(id), name: String(name) };
  });
};

const createLeaveEntryId = () => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  throw new Error('Cannot create a leave entry because secure ID generation is unavailable.');
};

const buildLeaveEntryPayload = (entry, timesheetId) => ({
  leave_entry_id: createLeaveEntryId(),
  timesheet_id: timesheetId,
  type: entry.type,
  leave_type: entry.type === 'leave' ? entry.leaveTypeId || entry.leaveType || null : null,
  non_billable_reason: entry.type === 'non-billable'
    ? entry.nonBillableId || entry.nonBillableReason?.trim() || null
    : null,
  entry_date: entry.date,
  hours: Number(entry.hours),
  created_date: new Date().toISOString()
});

const getBillableEntries = (entries) =>
  entries.filter((entry) => entry.type === 'billable');

const getLeaveEntries = (entries) =>
  entries.filter((entry) =>
    entry.type !== 'billable' && (Number(entry.hours) || 0) > 0
  );

const buildTimesheetPayload = (timesheet) => {
  const billableEntries = getBillableEntries(timesheet.entries);
  const weekDates = getWeekDates(timesheet.weekOf);
  const partyId = getValue(timesheet, 'partyId', 'party_id');
  const today = formatDateInput(new Date());
  if (partyId === undefined || partyId === null || partyId === '') {
    throw new Error('Cannot create a timesheet without a party ID.');
  }
  const projectId = getValue(timesheet, 'projectId', 'project_id');
  if (billableEntries.length > 0 && (projectId === undefined || projectId === null || projectId === '')) {
    throw new Error('Cannot create a timesheet without a project ID.');
  }
  const billableHoursByDate = new Map(
    billableEntries.map((entry) => [entry.date, Number(entry.hours) || 0])
  );

  return {
    party_id: partyId,
    project_id: projectId || null,
    week_start_date: weekDates[0],
    week_end_date: weekDates[6],
    ...Object.fromEntries(weekDates.map((date) => [
      weekdayColumnByDay[new Date(`${date}T00:00:00`).getDay()],
      billableHoursByDate.get(date) || 0
    ])),
    total_work_hours: billableEntries.reduce(
      (total, entry) => total + (Number(entry.hours) || 0),
      0
    ),
    status: timesheet.status || 'pending',
    summary: timesheet.notes || '',
    created_date: today,
    modified_date: today
  };
};

export const createTimesheet = async (timesheet) => {
  const timesheetPayload = buildTimesheetPayload(timesheet);
  const createdResponse = await request('/', {
    method: 'POST',
    body: JSON.stringify(timesheetPayload)
  });
  const createdRecord = unwrapObject(createdResponse);
  const timesheetId = getTimesheetId(createdRecord);
  if (timesheetId === undefined || timesheetId === null) {
    throw new Error('Timesheets API created the record but did not return its ID.');
  }

  const leaveEntries = getLeaveEntries(timesheet.entries);
  if (leaveEntries.length > 0) {
    for (let index = 0; index < leaveEntries.length; index += 1) {
      try {
        await request(`/${encodeURIComponent(timesheetId)}/leave-entries`, {
          method: 'POST',
          body: JSON.stringify(buildLeaveEntryPayload(leaveEntries[index], timesheetId))
        });
      } catch (error) {
        throw new Error(
          `Timesheet ${timesheetId} was created, but leave entry ${index + 1} of ${leaveEntries.length} could not be saved: ${error.message}`
        );
      }
    }
  }

  const savedEntries = createdRecord.entries === undefined
    ? getBillableEntries(timesheet.entries)
    : parseEmbeddedEntries(createdRecord.entries);
  return normalizeTimesheet(
    {
      ...timesheet,
      ...createdRecord,
      week_start_date: getValue(createdRecord, 'week_start_date', 'weekStartDate') ??
        timesheetPayload.week_start_date,
      timesheet_id: timesheetId
    },
    [...savedEntries, ...getLeaveEntries(timesheet.entries)]
  );
};

export const updateTimesheetStatus = async (timesheet, status, reviewedBy, reviewNote) => {
  const update = {
    ...timesheet,
    status,
    reviewedBy,
    reviewedAt: new Date().toISOString(),
    reviewNote
  };
  const response = await request(`/${encodeURIComponent(timesheet.id)}`, {
    method: 'PUT',
    body: JSON.stringify(buildTimesheetPayload(update))
  });
  const updatedRecord = unwrapObject(response);
  return normalizeTimesheet(
    { ...update, ...updatedRecord, timesheet_id: timesheet.id },
    timesheet.entries
  );
};
