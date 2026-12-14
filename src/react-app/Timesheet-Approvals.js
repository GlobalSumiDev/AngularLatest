import React, { useEffect, useState } from 'react';
import Sidebar from './Sidebar';
import { FiSearch } from 'react-icons/fi';
import config from './config';
import { getStoredUserEmail } from './timesheetStorage';
import { getTimesheets, updateTimesheetStatus } from './timesheetApi';

const formatWeekRange = (weekOf) => {
  const date = new Date(`${weekOf}T00:00:00`);
  if (Number.isNaN(date.getTime())) return weekOf;
  date.setDate(date.getDate() - date.getDay());
  const end = new Date(date);
  end.setDate(date.getDate() + 6);
  const dateOptions = { month: 'short', day: 'numeric', year: 'numeric' };
  return `${date.toLocaleDateString(undefined, dateOptions)} - ${end.toLocaleDateString(undefined, dateOptions)}`;
};

const getWeekStartDate = (weekOf) => {
  const date = new Date(`${weekOf}T00:00:00`);
  if (Number.isNaN(date.getTime())) return '';
  date.setDate(date.getDate() - date.getDay());
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
};

const formatEntryDate = (date, index) => {
  if (!date) return `Day ${index + 1}`;
  const parsedDate = new Date(`${date}T00:00:00`);
  return Number.isNaN(parsedDate.getTime())
    ? date
    : parsedDate.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
};

const TimesheetApprovals = () => {
  const [timesheets, setTimesheets] = useState([]);
  const [userRole, setUserRole] = useState('');
  const [reviewerEmail, setReviewerEmail] = useState('');
  const [employeeNames, setEmployeeNames] = useState({});
  const [employeeSearch, setEmployeeSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [weekFilter, setWeekFilter] = useState('all');
  const [reviewNotes, setReviewNotes] = useState({});
  const [feedback, setFeedback] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let isMounted = true;

    const fetchTimesheets = async () => {
      try {
        const records = await getTimesheets();
        if (isMounted) setTimesheets(records);
      } catch (error) {
        console.error('Error loading timesheets:', error);
        if (isMounted) setFeedback(error.message || 'Unable to load timesheets.');
      }
    };

    const fetchCurrentUser = async () => {
      try {
        const token = localStorage.getItem('authToken');
        const headers = { 'Content-Type': 'application/json' };
        if (token) headers.Authorization = `Bearer ${token}`;

        const response = await fetch(`${config.BASE_URL}/user/me`, { headers });
        if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
        const user = await response.json();
        if (isMounted) {
          setUserRole(user.role || '');
          setReviewerEmail(user.email || user.username || getStoredUserEmail());
        }

        if (user.role?.toLowerCase() === 'admin') {
          try {
            const usersResponse = await fetch(`${config.BASE_URL}/user/getusers`, { headers });
            if (!usersResponse.ok) throw new Error(`HTTP error! status: ${usersResponse.status}`);
            const users = await usersResponse.json();
            if (!Array.isArray(users)) throw new Error('Employee directory response must be an array.');
            if (isMounted) {
              setEmployeeNames(users.reduce((names, employee) => {
                if (employee.email) {
                  names[employee.email.toLowerCase()] =
                    employee.username || employee.name || employee.email;
                }
                return names;
              }, {}));
            }
          } catch (error) {
            console.error('Error loading employee names:', error);
            if (isMounted) {
              setFeedback('Employee names could not be loaded. You can still search by email.');
            }
          }
        }
      } catch (error) {
        console.error('Error fetching current user:', error);
        if (isMounted) setFeedback('Unable to verify your admin account.');
      }
    };

    Promise.all([fetchTimesheets(), fetchCurrentUser()]).finally(() => {
      if (isMounted) setLoading(false);
    });
    return () => {
      isMounted = false;
    };
  }, []);

  const handleReview = async (timesheetId, status) => {
    if (userRole.toLowerCase() !== 'admin') {
      setFeedback('Only an admin can review timesheets.');
      return;
    }

    const timesheet = timesheets.find((record) => String(record.id) === String(timesheetId));
    if (!timesheet || timesheet.status !== 'pending') {
      setFeedback('This timesheet has already been reviewed. Refresh the page to see the latest status.');
      return;
    }

    try {
      const reviewNote = reviewNotes[timesheetId]?.trim() || '';
      const updatedTimesheet = await updateTimesheetStatus(
        timesheet,
        status,
        reviewerEmail || 'Admin',
        reviewNote
      );
      setTimesheets((currentTimesheets) =>
        currentTimesheets.map((record) =>
          String(record.id) === String(timesheetId) ? updatedTimesheet : record
        )
      );
      setReviewNotes((currentNotes) => {
        const nextNotes = { ...currentNotes };
        delete nextNotes[timesheetId];
        return nextNotes;
      });
      setFeedback(`Timesheet ${status}.`);
    } catch (error) {
      console.error('Error updating timesheet status:', error);
      setFeedback(error.message || 'Unable to update the timesheet. Please try again.');
    }
  };

  const isAdmin = userRole.toLowerCase() === 'admin';
  const normalizedSearch = employeeSearch.trim().toLowerCase();
  const availableWeeks = Array.from(new Set(
    timesheets.map((timesheet) => getWeekStartDate(timesheet.weekOf)).filter(Boolean)
  )).sort((left, right) => right.localeCompare(left));
  const matchingTimesheets = timesheets.filter((timesheet) => {
    const email = (timesheet.employeeEmail || '').toLowerCase();
    const name = (
      timesheet.employeeName ||
      employeeNames[email] ||
      ''
    ).toLowerCase();
    const matchesEmployee =
      !normalizedSearch || name.includes(normalizedSearch) || email.includes(normalizedSearch);
    const matchesStatus = statusFilter === 'all' || timesheet.status === statusFilter;
    const matchesWeek = weekFilter === 'all' || getWeekStartDate(timesheet.weekOf) === weekFilter;
    return matchesEmployee && matchesStatus && matchesWeek;
  });
  matchingTimesheets.sort((left, right) => new Date(right.submittedAt) - new Date(left.submittedAt));
  const pendingCount = matchingTimesheets.filter((timesheet) => timesheet.status === 'pending').length;
  const getEmployeeDisplayName = (timesheet) =>
    timesheet.employeeName ||
    employeeNames[(timesheet.employeeEmail || '').toLowerCase()] ||
    timesheet.employeeEmail ||
    'Unknown employee';

  return (
    <section className="timesheet-approvals-page">
      <style>{`
        .timesheet-approvals-page {
          min-height: 100vh;
          padding: 120px 24px 40px;
          background: #f3f5f9;
          color: #172033;
          box-sizing: border-box;
        }
        .timesheet-approvals-layout {
          display: flex;
          gap: 24px;
          max-width: 1440px;
          margin: 0 auto;
        }
        .timesheet-approvals-content {
          flex: 1;
          min-width: 0;
        }
        .timesheet-approvals-content > h2 {
          margin: 0 0 6px;
          color: #172033;
          font-size: 30px;
          font-weight: 700;
        }
        .timesheet-approvals-content > p:not(.timesheet-approval-feedback) {
          margin: 0 0 20px;
          color: #667085;
          line-height: 1.5;
        }
        .timesheet-approvals-card {
          padding: 24px;
          margin-bottom: 20px;
          background: #fff;
          border: 1px solid #e4e8f0;
          border-radius: 12px;
          box-shadow: 0 4px 16px rgba(26, 39, 68, 0.04);
        }
        .timesheet-record-list {
          display: grid;
          gap: 16px;
        }
        .timesheet-record {
          overflow: hidden;
          border: 1px solid #e4e8f0;
          border-radius: 10px;
          background: #fff;
        }
        .timesheet-record-header {
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 12px;
          padding: 14px 18px;
          border-bottom: 1px solid #e4e8f0;
          background: #f8f9fc;
        }
        .timesheet-record-header h4 {
          margin: 0;
          font-size: 16px;
        }
        .timesheet-record-details {
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
          gap: 16px;
          padding: 16px 18px;
        }
        .timesheet-record-detail {
          min-width: 0;
        }
        .timesheet-record-label {
          display: block;
          margin-bottom: 4px;
          color: #667085;
          font-size: 11px;
          font-weight: 700;
          letter-spacing: 0.04em;
          text-transform: uppercase;
        }
        .timesheet-record-value {
          overflow-wrap: anywhere;
          font-size: 14px;
          font-weight: 600;
        }
        .timesheet-entry-section {
          padding: 0 18px 18px;
        }
        .timesheet-entry-section h5 {
          margin: 0 0 10px;
          color: #344054;
          font-size: 13px;
        }
        .timesheet-entry-grid {
          display: grid;
          grid-template-columns: repeat(7, minmax(0, 1fr));
          gap: 8px;
        }
        .timesheet-entry-day {
          display: grid;
          align-content: start;
          gap: 5px;
          min-width: 0;
          min-height: 100px;
          padding: 10px;
          border: 1px solid #e4e8f0;
          border-radius: 8px;
          background: #fbfcfe;
          color: #344054;
          font-size: 12px;
          overflow-wrap: anywhere;
        }
        .timesheet-entry-day strong {
          color: #172033;
          font-size: 12px;
        }
        .timesheet-entry-type {
          color: #475467;
          font-weight: 600;
        }
        .timesheet-entry-reason {
          color: #667085;
          white-space: normal;
        }
        .timesheet-record-review {
          display: flex;
          justify-content: space-between;
          align-items: flex-end;
          gap: 16px;
          padding: 16px 18px;
          border-top: 1px solid #e4e8f0;
          background: #fcfcfd;
        }
        .timesheet-record-review-field {
          flex: 1;
          min-width: 200px;
        }
        .timesheet-approval-note {
          width: 100%;
          padding: 10px 12px;
          border: 1px solid #d0d5dd;
          border-radius: 7px;
          box-sizing: border-box;
          font: inherit;
        }
        .timesheet-filter-controls {
          display: flex;
          gap: 12px;
          align-items: center;
          flex-wrap: wrap;
          margin-bottom: 20px;
        }
        .timesheet-search-field {
          position: relative;
          flex: 1;
          max-width: 480px;
        }
        .timesheet-employee-search,
        .timesheet-status-filter,
        .timesheet-week-filter {
          padding: 11px 12px;
          border: 1px solid #d0d5dd;
          border-radius: 7px;
          box-sizing: border-box;
          font: inherit;
        }
        .timesheet-employee-search {
          width: 100%;
          padding-left: 38px;
        }
        .timesheet-search-icon {
          position: absolute;
          top: 50%;
          left: 12px;
          transform: translateY(-50%);
          color: #667085;
          pointer-events: none;
        }
        .timesheet-status-filter,
        .timesheet-week-filter {
          min-width: 170px;
          background: #fff;
        }
        .timesheet-approval-actions {
          display: flex;
          gap: 10px;
        }
        .timesheet-approval-actions button {
          padding: 9px 14px;
          border: 0;
          border-radius: 7px;
          color: #fff;
          font: inherit;
          font-weight: 600;
          cursor: pointer;
        }
        .timesheet-approve {
          background: #19723b;
        }
        .timesheet-reject {
          background: #b42318;
        }
        .timesheet-approval-feedback {
          padding: 12px 14px;
          border-radius: 7px;
          background: #fff4e5;
          color: #8a4b08;
        }
        .timesheet-approval-status {
          font-weight: 700;
          text-transform: capitalize;
        }
        .timesheet-approval-status.approved {
          color: #176b35;
        }
        .timesheet-approval-status.rejected {
          color: #a4262c;
        }
        .timesheet-approval-status.pending {
          color: #8a4b08;
        }
        @media (max-width: 900px) {
          .timesheet-entry-grid {
            grid-template-columns: repeat(4, minmax(0, 1fr));
          }
        }
        @media (max-width: 640px) {
          .timesheet-approvals-page {
            padding: 100px 12px 24px;
          }
          .timesheet-approvals-layout {
            display: block;
          }
          .timesheet-approvals-card {
            padding: 18px;
          }
          .timesheet-entry-grid {
            grid-template-columns: repeat(2, minmax(0, 1fr));
          }
          .timesheet-record-review {
            align-items: stretch;
            flex-direction: column;
          }
          .timesheet-approval-actions {
            flex-wrap: wrap;
          }
        }
      `}</style>

      <div className="timesheet-approvals-layout">
        <Sidebar activePage="timesheet-approvals" />
        <main className="timesheet-approvals-content">
          <h2>Timesheet approvals</h2>
          <p>Review and approve or reject employee submissions.</p>
         

          {feedback && <p className="timesheet-approval-feedback" role="status">{feedback}</p>}
          {loading ? (
            <p>Verifying admin access…</p>
          ) : !isAdmin ? (
            <section className="timesheet-approvals-card">
              <p>Access denied. This page is available to admins only.</p>
            </section>
          ) : (
            <>
              <div className="timesheet-filter-controls">
                <div className="timesheet-search-field">
                  <FiSearch className="timesheet-search-icon" aria-hidden="true" />
                  <input
                    className="timesheet-employee-search"
                    type="search"
                    aria-label="Search timesheets by employee name or email"
                    placeholder="Search by employee name or email"
                    value={employeeSearch}
                    onChange={(event) => setEmployeeSearch(event.target.value)}
                  />
                </div>
                <select
                  className="timesheet-status-filter"
                  aria-label="Filter timesheets by status"
                  value={statusFilter}
                  onChange={(event) => setStatusFilter(event.target.value)}
                >
                  <option value="all">All statuses</option>
                  <option value="pending">Pending</option>
                  <option value="approved">Approved</option>
                  <option value="rejected">Rejected</option>
                </select>
                <select
                  className="timesheet-week-filter"
                  aria-label="Filter timesheets by calendar week"
                  value={weekFilter}
                  onChange={(event) => setWeekFilter(event.target.value)}
                >
                  <option value="all">All calendar weeks</option>
                  {availableWeeks.map((week) => (
                    <option key={week} value={week}>{formatWeekRange(week)}</option>
                  ))}
                </select>
              </div>
              <section className="timesheet-approvals-card">
                <h3>Employee timesheets ({matchingTimesheets.length}) · Pending review ({pendingCount})</h3>
                {matchingTimesheets.length === 0 ? (
                  <p>
                    {normalizedSearch || statusFilter !== 'all' || weekFilter !== 'all'
                      ? 'No timesheets match the selected filters.'
                      : 'No employee timesheets have been submitted.'}
                  </p>
                ) : (
                  <div className="timesheet-record-list">
                    {matchingTimesheets.map((timesheet) => (
                      <article className="timesheet-record" key={timesheet.id}>
                        <header className="timesheet-record-header">
                          <h4>{getEmployeeDisplayName(timesheet)}</h4>
                          <span className={`timesheet-approval-status ${timesheet.status}`}>
                            {timesheet.status}
                          </span>
                        </header>
                        <div className="timesheet-record-details">
                          <div className="timesheet-record-detail">
                            <span className="timesheet-record-label">Employee email</span>
                            <span className="timesheet-record-value">{timesheet.employeeEmail || '—'}</span>
                          </div>
                          <div className="timesheet-record-detail">
                            <span className="timesheet-record-label">Calendar week</span>
                            <span className="timesheet-record-value">{formatWeekRange(timesheet.weekOf)}</span>
                          </div>
                          <div className="timesheet-record-detail">
                            <span className="timesheet-record-label">Project</span>
                            <span className="timesheet-record-value">{timesheet.project || 'Not specified'}</span>
                          </div>
                          <div className="timesheet-record-detail">
                            <span className="timesheet-record-label">Total hours</span>
                            <span className="timesheet-record-value">
                              {Number(timesheet.totalHours || 0).toFixed(2)}
                            </span>
                          </div>
                          {timesheet.notes && (
                            <div className="timesheet-record-detail">
                              <span className="timesheet-record-label">Work summary</span>
                              <span className="timesheet-record-value">{timesheet.notes}</span>
                            </div>
                          )}
                        </div>
                        <section className="timesheet-entry-section">
                          <h5>Date and time entries</h5>
                          <div className="timesheet-entry-grid">
                            {timesheet.entries.map((entry, index) => (
                              <div className="timesheet-entry-day" key={`${timesheet.id}-${index}`}>
                                <strong>{formatEntryDate(entry.date, index)}</strong>
                                <span>{Number(entry.hours || 0).toFixed(2)} hours</span>
                                <span className="timesheet-entry-type">{entry.type}</span>
                                {entry.leaveType && <span>{entry.leaveType}</span>}
                                {entry.type === 'non-billable' && entry.nonBillableReason && (
                                  <span className="timesheet-entry-reason">{entry.nonBillableReason}</span>
                                )}
                              </div>
                            ))}
                          </div>
                        </section>
                        <div className="timesheet-record-review">
                          {timesheet.status === 'pending' ? (
                            <>
                              <div className="timesheet-record-review-field">
                                <label htmlFor={`approval-note-${timesheet.id}`}>
                                  Review note (optional)
                                </label>
                                <input
                                  id={`approval-note-${timesheet.id}`}
                                  className="timesheet-approval-note"
                                  type="text"
                                  value={reviewNotes[timesheet.id] || ''}
                                  onChange={(event) =>
                                    setReviewNotes((currentNotes) => ({
                                      ...currentNotes,
                                      [timesheet.id]: event.target.value
                                    }))
                                  }
                                />
                              </div>
                              <div className="timesheet-approval-actions">
                                <button
                                  className="timesheet-approve"
                                  type="button"
                                  onClick={() => handleReview(timesheet.id, 'approved')}
                                >
                                  Approve
                                </button>
                                <button
                                  className="timesheet-reject"
                                  type="button"
                                  onClick={() => handleReview(timesheet.id, 'rejected')}
                                >
                                  Reject
                                </button>
                              </div>
                            </>
                          ) : (
                            <div>
                              <p>
                                Reviewed by {timesheet.reviewedBy || 'Admin'}
                                {timesheet.reviewedAt &&
                                  ` on ${new Date(timesheet.reviewedAt).toLocaleDateString()}`}
                              </p>
                              {timesheet.reviewNote && <p>{timesheet.reviewNote}</p>}
                            </div>
                          )}
                        </div>
                      </article>
                    ))}
                  </div>
                )}
              </section>
            </>
          )}
        </main>
      </div>
    </section>
  );
};

export default TimesheetApprovals;