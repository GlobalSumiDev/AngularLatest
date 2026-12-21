import React, { useEffect, useMemo, useRef, useState } from 'react';
import toastr from 'toastr';
import Sidebar from './Sidebar';
import config from './config';
import { getStoredUserEmail } from './timesheetStorage';
import {
  createTimesheet,
  deleteTimesheetAttachment,
  getPartyId,
  getProjects,
  getTimesheetAttachmentsById,
  getTimesheets,
  saveTimesheetAttachment,
  updateTimesheet,
  uploadTimesheetAttachment
} from './timesheetApi';

const API_URL = config.BASE_URL.replace(/\/+$/, '');


const formatDateInput = (date) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

const getTodayDate = () => formatDateInput(new Date());

const getWeekStartDate = (dateInput) => {
  if (!dateInput) return '';
  const date = new Date(`${dateInput}T00:00:00`);
  if (Number.isNaN(date.getTime())) return '';
  date.setDate(date.getDate() - date.getDay());
  return formatDateInput(date);
};

const formatWeekRange = (weekOf) => {
  const weekStart = getWeekStartDate(weekOf);
  if (!weekStart) return weekOf;
  const start = new Date(`${weekStart}T00:00:00`);
  const end = new Date(start);
  end.setDate(start.getDate() + 6);
  const dateOptions = { month: 'short', day: 'numeric', year: 'numeric' };
  return `${start.toLocaleDateString(undefined, dateOptions)} - ${end.toLocaleDateString(undefined, dateOptions)}`;
};

const Timesheet = () => {
  const [selectedDate, setSelectedDate] = useState(getTodayDate);
  const [projectId, setProjectId] = useState('');
  const [projects, setProjects] = useState([]);
  const [attachments, setAttachments] = useState([]);
  const [savedAttachments, setSavedAttachments] = useState([]);
  const [isLoadingSavedAttachments, setIsLoadingSavedAttachments] = useState(false);
  const [deletingAttachmentId, setDeletingAttachmentId] = useState('');
  const attachmentIdSequence = useRef(0);
  const [entries, setEntries] = useState(
    Array.from({ length: 7 }, () => ({
      type: 'billable',
      hours: '',
      leaveType: '',
      nonBillableReason: ''
    }))
  );
  const [notes, setNotes] = useState('');
  const [feedback, setFeedback] = useState('');
  const [userEmail, setUserEmail] = useState('');
  const [partyId, setPartyId] = useState('');
  const [isEmployeeParty, setIsEmployeeParty] = useState(false);
  const [myTimesheets, setMyTimesheets] = useState([]);
  const [isLoadingTimesheets, setIsLoadingTimesheets] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    let isMounted = true;
    const loadMyTimesheets = async () => {
      try {
        const token = localStorage.getItem('authToken');
        const headers = { 'Content-Type': 'application/json' };
        if (token) headers.Authorization = `Bearer ${token}`;
        const [userResponse, partiesResponse, availableProjects] = await Promise.all([
          fetch(`${API_URL}/user/me`, { headers }),
          fetch(`${API_URL}/party/get-all-parties`, { headers }),
          getProjects()
        ]);
        if (!userResponse.ok) throw new Error(`Unable to verify your account (${userResponse.status}).`);
        if (!partiesResponse.ok) throw new Error(`Unable to verify your employee record (${partiesResponse.status}).`);

        const user = await userResponse.json();
        const partyResponse = await partiesResponse.json();
        const parties = Array.isArray(partyResponse)
          ? partyResponse
          : partyResponse.data || partyResponse.parties;
        if (!Array.isArray(parties)) throw new Error('Employee directory response must be an array.');

        const userId = user.id ?? user.user_id ?? user.userId;
        const hasEmployeeParty = userId !== undefined && userId !== null && parties.some((party) => {
          const assignedUserId = party.assigned_to ?? party.assigned_user_id;
          return String(party.party_type || '').toLowerCase() === 'employee' &&
            assignedUserId !== undefined &&
            assignedUserId !== null &&
            String(assignedUserId) === String(userId);
        });
        if (!hasEmployeeParty) {
          if (isMounted) {
            setFeedback('Only users assigned to an employee party can submit timesheets.');
          }
          return;
        }

        const email = user.email || getStoredUserEmail();
        if (!email) throw new Error('Current user email is missing.');
        const employeePartyId = await getPartyId(userId);
        const timesheets = await getTimesheets();
        if (isMounted) {
          setUserEmail(email);
          setPartyId(employeePartyId);
          setProjects(availableProjects);
          setIsEmployeeParty(true);
          setMyTimesheets(
            timesheets.filter(
              (timesheet) => String(timesheet.partyId) === String(employeePartyId)
            )
          );
        }
      } catch (error) {
        console.error('Error loading timesheets:', error);
        if (isMounted) setFeedback(error.message || 'Unable to load your timesheets.');
      } finally {
        if (isMounted) setIsLoadingTimesheets(false);
      }
    };

    loadMyTimesheets();
    return () => {
      isMounted = false;
    };
  }, []);

  const weekDays = useMemo(() => {
    if (!selectedDate) return [];
    const start = new Date(`${selectedDate}T00:00:00`);
    start.setDate(start.getDate() - start.getDay());
    return Array.from({ length: 7 }, (_, index) => {
      const date = new Date(start);
      date.setDate(start.getDate() + index);
      return date;
    });
  }, [selectedDate]);
  const weekStart = weekDays.length ? formatDateInput(weekDays[0]) : '';
  const approvedTimesheet = myTimesheets.find(
    (timesheet) =>
      timesheet.status === 'approved' && getWeekStartDate(timesheet.weekOf) === weekStart
  );
  const selectedWeekTimesheet = approvedTimesheet || myTimesheets
    .filter((timesheet) => getWeekStartDate(timesheet.weekOf) === weekStart)
    .sort((left, right) => new Date(right.submittedAt) - new Date(left.submittedAt))[0];
  const isWeekApproved = Boolean(approvedTimesheet);

  useEffect(() => {
    if (!selectedWeekTimesheet?.id) {
      setSavedAttachments([]);
      setIsLoadingSavedAttachments(false);
      return;
    }
    if (isSubmitting) return;

    let isMounted = true;
    setSavedAttachments([]);
    setIsLoadingSavedAttachments(true);
    getTimesheetAttachmentsById(selectedWeekTimesheet.id)
      .then((files) => {
        if (isMounted) setSavedAttachments(files);
      })
      .catch((error) => {
        console.error('Error loading timesheet attachments:', error);
        if (isMounted) {
          setFeedback(error.message || 'Unable to load timesheet attachments.');
        }
      })
      .finally(() => {
        if (isMounted) setIsLoadingSavedAttachments(false);
      });

    return () => {
      isMounted = false;
    };
  }, [selectedWeekTimesheet?.id, isSubmitting]);

  useEffect(() => {
    if (!weekStart) return;

    if (selectedWeekTimesheet) {
      const selectedProjectId = selectedWeekTimesheet.projectId ||
        projects.find((item) => item.name === selectedWeekTimesheet.project)?.id ||
        '';
      setProjectId(String(selectedProjectId));
      setEntries(selectedWeekTimesheet.entries || Array.from(
        { length: 7 },
        () => ({ type: 'billable', hours: '', leaveType: '', nonBillableReason: '' })
      ));
      setNotes(selectedWeekTimesheet.notes || '');
    } else {
      setProjectId('');
      setEntries(Array.from(
        { length: 7 },
        () => ({ type: 'billable', hours: '', leaveType: '', nonBillableReason: '' })
      ));
      setNotes('');
    }
    setFeedback('');
  }, [weekStart, selectedWeekTimesheet, projects]);

  useEffect(() => {
    setAttachments([]);
  }, [weekStart]);

  const billableHours = entries.reduce(
    (total, entry) => total + (entry.type === 'billable' ? Number(entry.hours) || 0 : 0),
    0
  );
  const nonBillableHours = entries.reduce(
    (total, entry) => total + (entry.type === 'non-billable' ? Number(entry.hours) || 0 : 0),
    0
  );
  const workHours = billableHours + nonBillableHours;
  const leaveHours = entries.reduce(
    (total, entry) => total + (entry.type === 'leave' ? Number(entry.hours) || 0 : 0),
    0
  );
  const totalHours = workHours + leaveHours;

  const updateEntry = (index, updates) => {
    setEntries((currentEntries) =>
      currentEntries.map((entry, entryIndex) =>
        entryIndex === index ? { ...entry, ...updates } : entry
      )
    );
    clearFeedback();
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (isSubmitting) return;
    if (!isEmployeeParty) {
      setFeedback('Only users assigned to an employee party can submit timesheets.');
      return;
    }
    if (!userEmail) {
      setFeedback('Unable to identify your account. Please log in again.');
      return;
    }

    let savedTimesheets;
    try {
      savedTimesheets = await getTimesheets();
    } catch (error) {
      console.error('Error loading timesheets before submission:', error);
      setFeedback(error.message || 'Unable to check your timesheet history. Please try again.');
      return;
    }
    const employeeTimesheets = savedTimesheets.filter(
      (timesheet) => String(timesheet.partyId) === String(partyId)
    );

    const approvedForWeek = employeeTimesheets.some(
      (timesheet) =>
        timesheet.status === 'approved' &&
        getWeekStartDate(timesheet.weekOf) === weekStart
    );
    if (approvedForWeek) {
      setMyTimesheets(employeeTimesheets);
      setFeedback(`A timesheet for the week of ${weekStart} has already been approved.`);
      return;
    }
    const pendingTimesheet = employeeTimesheets
      .filter((timesheet) =>
        timesheet.status === 'pending' && getWeekStartDate(timesheet.weekOf) === weekStart
      )
      .sort((left, right) => new Date(right.submittedAt) - new Date(left.submittedAt))[0];

    const hasInvalidBillableHours = entries.some((entry, index) =>
      entry.type === 'billable' &&
      weekDays[index].getDay() !== 0 &&
      weekDays[index].getDay() !== 6 &&
      (!Number.isFinite(Number(entry.hours)) || Number(entry.hours) <= 0)
    );
    // if (hasInvalidBillableHours) { Mega
    //   setFeedback('Billable hours must be greater than 0 on weekdays. Change the entry type for days without billable work.');
    //   return;
    // }
    if (workHours > 0 && !projectId) {
      setFeedback('Please enter a client / project name.');
      return;
    }
    if (totalHours <= 0) {
      setFeedback('Enter hours for at least one day before submitting.');
      return;
    }
    if (totalHours > 40) {
      setFeedback('The weekly total cannot exceed 40 hours.');
      return;
    }

    setIsSubmitting(true);
    let savedTimesheet;
    let uploadedAttachment;
    try {
      const submission = {
        weekOf: weekStart,
        projectId,
        project: projects.find((item) => item.id === projectId)?.name || '',
        entries: entries.map((entry, index) => ({
          ...entry,
          date: formatDateInput(weekDays[index])
        })),
        notes,
        totalHours,
        employeeEmail: userEmail,
        partyId,
        submittedAt: new Date().toISOString(),
        status: 'pending'
      };
      savedTimesheet = pendingTimesheet
        ? await updateTimesheet({ ...pendingTimesheet, ...submission, id: pendingTimesheet.id })
        : await createTimesheet(submission);
      setMyTimesheets((currentTimesheets) => {
        const alreadyListed = currentTimesheets.some(
          (timesheet) => String(timesheet.id) === String(savedTimesheet.id)
        );
        return alreadyListed
          ? currentTimesheets.map((timesheet) =>
            String(timesheet.id) === String(savedTimesheet.id) ? savedTimesheet : timesheet
          )
          : [...currentTimesheets, savedTimesheet];
      });

      for (const selectedAttachment of attachments) {
        let folderAttachment = selectedAttachment.uploadedAttachment;
        if (!folderAttachment) {
          folderAttachment = await uploadTimesheetAttachment(
            partyId,
            weekStart,
            selectedAttachment.file
          );
          setAttachments((currentAttachments) =>
            currentAttachments.map((item) =>
              item.id === selectedAttachment.id
                ? { ...item, uploadedAttachment: folderAttachment }
                : item
            )
          );
        }
        uploadedAttachment = folderAttachment;
        await saveTimesheetAttachment(savedTimesheet.id, folderAttachment);
        uploadedAttachment = null;
        setAttachments((currentAttachments) =>
          currentAttachments.filter((item) => item.id !== selectedAttachment.id)
        );
      }

      setFeedback('');
      toastr.success(
        pendingTimesheet
          ? 'Timesheet updated successfully and remains pending admin review.'
          : 'Timesheet submitted successfully and is pending admin review.',
        '',
        { positionClass: 'toast-bottom-right' }
      );
    } catch (error) {
      console.error('Error submitting timesheet:', error);
      if (savedTimesheet && uploadedAttachment) {
        setFeedback(
          `Timesheet ${pendingTimesheet ? 'updated' : 'submitted'}, but its attachment was uploaded and could not be linked: ${error.message}`
        );
      } else if (savedTimesheet) {
        setFeedback(
          `Timesheet ${pendingTimesheet ? 'updated' : 'submitted'}, but its attachment could not be uploaded: ${error.message}`
        );
      } else {
        setFeedback(error.message || 'Unable to submit the timesheet. Please try again.');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const clearFeedback = () => setFeedback('');

  const changeSelectedWeek = (weekOffset) => {
    if (!selectedDate) return;
    const date = new Date(`${selectedDate}T00:00:00`);
    date.setDate(date.getDate() + weekOffset * 7);
    setSelectedDate(formatDateInput(date));
    clearFeedback();
  };

  const handleDeleteSavedAttachment = async (attachment) => {
    const attachmentId = String(attachment.item_id);
    setDeletingAttachmentId(attachmentId);
    try {
      await deleteTimesheetAttachment(selectedWeekTimesheet.id, attachmentId);
      setSavedAttachments((currentAttachments) =>
        currentAttachments.filter((item) => String(item.item_id) !== attachmentId)
      );
      setFeedback('');
      toastr.success('Attachment deleted successfully.', '', {
        positionClass: 'toast-bottom-right'
      });
    } catch (error) {
      console.error('Error deleting timesheet attachment:', error);
      setFeedback(error.message || 'Unable to delete the attachment.');
    } finally {
      setDeletingAttachmentId('');
    }
  };

  return (
    <section className="timesheet-page">
      <style>{`
        .timesheet-page {
          min-height: 100vh;
          padding: 120px 24px 40px;
          background: #f3f5f9;
          color: #172033;
          box-sizing: border-box;
        }
        .timesheet-layout {
          display: flex;
          gap: 24px;
          max-width: 1440px;
          margin: 0 auto;
        }
        .timesheet-content {
          flex: 1;
          min-width: 0;
        }
        .timesheet-heading {
          margin: 0 0 6px;
          color: #172033;
          font-size: 30px;
          font-weight: 700;
        }
        .timesheet-subtitle {
          margin: 0 0 20px;
          color: #667085;
          line-height: 1.5;
        }
        .timesheet-card {
          padding: 24px;
          margin-bottom: 20px;
          background: #fff;
          border: 1px solid #e4e8f0;
          border-radius: 12px;
          box-shadow: 0 4px 16px rgba(26, 39, 68, 0.04);
        }
        .timesheet-page .timesheet-card h2 {
          margin: 0 0 18px;
          padding: 0;
          font-size: 18px;
          font-weight: 700;
          line-height: 1.3;
        }
        .timesheet-notes-card h2 {
          margin-bottom: 8px;
        }
        .timesheet-fields {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 20px;
        }
        .timesheet-field label {
          display: block;
          margin-bottom: 7px;
          color: #344054;
          font-size: 14px;
          font-weight: 600;
        }
        .timesheet-date-navigation {
          display: flex;
          align-items: center;
          gap: 8px;
        }
        .timesheet-date-navigation input {
          flex: 1;
          min-width: 0;
          width: auto;
        }
        .timesheet-week-button {
          flex: 0 0 auto;
          min-width: 42px;
          padding: 10px 8px;
          border: 1px solid #d0d5dd;
          border-radius: 7px;
          background: #fff;
          color: #344054;
          font: inherit;
          font-weight: 600;
          cursor: pointer;
        }
        .timesheet-week-button:hover:not(:disabled) {
          background: #f3f5f9;
        }
        .timesheet-week-button:disabled {
          color: #98a2b3;
          cursor: not-allowed;
        }
        .timesheet-field input,
        .timesheet-field select,
        .timesheet-field textarea,
        .timesheet-day input,
        .timesheet-day textarea,
        .timesheet-day select {
          width: 100%;
          padding: 11px 12px;
          border: 1px solid #d0d5dd;
          border-radius: 7px;
          background: #fff;
          color: #172033;
          font: inherit;
          box-sizing: border-box;
        }
        .timesheet-field input:focus,
        .timesheet-field select:focus,
        .timesheet-field textarea:focus,
        .timesheet-day input:focus,
        .timesheet-day textarea:focus,
        .timesheet-day select:focus {
          border-color: #356ae6;
          outline: 3px solid rgba(53, 106, 230, 0.14);
        }
        .timesheet-field input:disabled,
        .timesheet-field select:disabled,
        .timesheet-field textarea:disabled,
        .timesheet-day input:disabled,
        .timesheet-day textarea:disabled,
        .timesheet-day select:disabled {
          background: #e9ecef;
          color: #667085;
          cursor: not-allowed;
        }
        .timesheet-days {
          display: grid;
          grid-template-columns: repeat(7, minmax(0, 1fr));
          gap: 12px;
        }
        .timesheet-day {
          min-width: 0;
          padding: 12px;
          border: 1px solid #e4e8f0;
          border-radius: 9px;
          background: #fbfcfe;
        }
        .timesheet-day label {
          display: block;
          margin-bottom: 9px;
          font-size: 13px;
          font-weight: 600;
        }
        .timesheet-day label span {
          display: block;
          margin-top: 3px;
          color: #667085;
          font-size: 12px;
          font-weight: 400;
        }
        .timesheet-total {
          display: flex;
          flex-wrap: wrap;
          justify-content: flex-end;
          gap: 24px;
          margin-top: 18px;
          padding-top: 16px;
          border-top: 1px solid #eaecf0;
          font-weight: 700;
        }
        .timesheet-total span {
          white-space: nowrap;
          padding: 8px 12px;
          border-radius: 7px;
          background: #f8f9fc;
          color: #344054;
        }
        .timesheet-day-entry {
          display: grid;
          gap: 8px;
          margin-top: 12px;
        }
        .timesheet-field textarea {
          min-height: 100px;
          resize: vertical;
        }
        .timesheet-saved-attachments {
          margin-top: 16px;
        }
        .timesheet-saved-attachments > strong {
          display: block;
          margin-bottom: 8px;
        }
        .timesheet-saved-attachments > p {
          margin: 8px 0 0;
          color: #667085;
        }
        .timesheet-attachment-list {
          display: grid;
          gap: 8px;
          margin: 12px 0 0;
          padding: 0;
          list-style: none;
        }
        .timesheet-attachment-item {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          padding: 12px;
          border: 1px solid #e4e8f0;
          border-radius: 7px;
          background: #fbfcfe;
        }
        .timesheet-attachment-details {
          display: grid;
          gap: 4px;
          min-width: 0;
        }
        .timesheet-attachment-details strong {
          overflow-wrap: anywhere;
        }
        .timesheet-attachment-details small {
          color: #667085;
        }
        .timesheet-attachment-item button {
          flex: 0 0 auto;
          padding: 7px 10px;
          border: 1px solid #d0d5dd;
          border-radius: 6px;
          background: #fff;
          color: #b42318;
          font: inherit;
          cursor: pointer;
        }
        .timesheet-attachment-item button:disabled {
          color: #667085;
          cursor: not-allowed;
        }
        .timesheet-feedback {
          margin: 0 0 16px;
          padding: 12px 14px;
          border-radius: 7px;
          background: #fff4e5;
          color: #8a4b08;
          font-size: 14px;
          line-height: 1.5;
        }
        .timesheet-demo-notice {
          padding: 12px 14px;
          margin: 0 0 20px;
          border: 1px solid #d6e4ff;
          border-radius: 8px;
          background: #eff5ff;
          color: #344f7a;
          font-size: 13px;
        }
        .timesheet-status-approved {
          border: 1px solid #b7dfc3;
          background: #e7f6ec;
          color: #176b35;
        }
        .timesheet-status-rejected {
          border: 1px solid #f4c7c7;
          background: #fdecec;
          color: #a4262c;
        }
        .timesheet-status-pending {
          border: 1px solid #f4d8a8;
          background: #fff4e5;
          color: #8a4b08;
        }
        .timesheet-actions {
          display: flex;
          justify-content: flex-end;
        }
        .timesheet-submit {
          padding: 12px 20px;
          border: 0;
          border-radius: 7px;
          background: #2459d3;
          color: #fff;
          font: inherit;
          font-weight: 600;
          cursor: pointer;
        }
        .timesheet-submit:hover {
          background: #1d49b1;
        }
        .timesheet-submit:disabled {
          background: #98a2b3;
          cursor: not-allowed;
        }
        @media (max-width: 900px) {
          .timesheet-days {
            grid-template-columns: repeat(4, minmax(100px, 1fr));
          }
        }
        @media (max-width: 640px) {
          .timesheet-page {
            padding: 100px 12px 24px;
          }
          .timesheet-layout {
            display: block;
          }
          .timesheet-fields {
            grid-template-columns: 1fr;
          }
          .timesheet-days {
            grid-template-columns: repeat(2, minmax(0, 1fr));
          }
          .timesheet-card {
            padding: 18px;
          }
        }
      `}</style>

      <div className="timesheet-layout">
        <Sidebar activePage="timesheet" />
        <main className="timesheet-content">
          <h2 className="timesheet-heading">Submit timesheet</h2>
          <p className="timesheet-subtitle">Enter work and leave for the selected week.</p>         

          {selectedWeekTimesheet && (
            <p className={`timesheet-feedback timesheet-status-${selectedWeekTimesheet.status}`} role="status">
              {formatWeekRange(selectedWeekTimesheet.weekOf)} · Status: {selectedWeekTimesheet.status}
              {isWeekApproved && ` · Approved total hours: ${Number(approvedTimesheet.totalHours || 0).toFixed(2)} · This week is locked.`}
            </p>
          )}

          <form onSubmit={handleSubmit}>
            <section className="timesheet-card">
              <h2>Timesheet details</h2>
              <div className="timesheet-fields">
                <div className="timesheet-field">
                  <label htmlFor="timesheet-selected-date">Select any date in the week</label>
                  <div className="timesheet-date-navigation">
                    <button
                      type="button"
                      className="timesheet-week-button"
                      aria-label="Previous week"
                      disabled={!selectedDate}
                      onClick={() => changeSelectedWeek(-1)}
                    >
                      &lt;&lt;
                    </button>
                    <input
                      id="timesheet-selected-date"
                      type="date"
                      value={selectedDate}
                      required
                      onChange={(event) => {
                        setSelectedDate(event.target.value);
                        clearFeedback();
                      }}
                    />
                    <button
                      type="button"
                      className="timesheet-week-button"
                      aria-label="Next week"
                      disabled={!selectedDate}
                      onClick={() => changeSelectedWeek(1)}
                    >
                      &gt;&gt;
                    </button>
                  </div>
                </div>
                <div className="timesheet-field">
                  <label htmlFor="timesheet-project">Client / project</label>
                  <select
                    id="timesheet-project"
                    value={projectId}
                    required={workHours > 0}
                    disabled={isWeekApproved}
                    onChange={(event) => {
                      setProjectId(event.target.value);
                      clearFeedback();
                    }}
                  >
                    <option value="">Select a client / project</option>
                    {projects.map((item) => (
                      <option key={item.id} value={item.id}>{item.name}</option>
                    ))}
                  </select>
                </div>
              </div>
            </section>           
    

            <section className="timesheet-card">
              <h2>Daily entries</h2>              
              <div className="timesheet-days">
                {weekDays.map((date, index) => (
                  <div className="timesheet-day" key={formatDateInput(date)}>
                    <label htmlFor={`timesheet-hours-${index}`}>
                      {date.toLocaleDateString(undefined, { weekday: 'short' })}
                      <span>{date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</span>
                    </label>
                    <div className="timesheet-day-entry">
                      <label htmlFor={`timesheet-hours-${index}`}>
                        {entries[index].type === 'leave' ? 'Leave hours' : 'Work hours'}
                      </label>
                      <input
                        id={`timesheet-hours-${index}`}
                        type="number"
                        // min={
                        //   entries[index].type === 'billable' &&
                        //   date.getDay() !== 0 &&
                        //   date.getDay() !== 6
                        //     ? '1'
                        //     : '0'
                        // }
                        max="12"
                        step="1"
                        inputMode="decimal"
                        value={entries[index].hours}
                        // required={
                        //   (entries[index].type === 'billable' &&
                        //     date.getDay() !== 0 &&
                        //     date.getDay() !== 6) //||
                        //   //entries[index].type === 'leave'
                        // }
                        disabled={isWeekApproved}
                        onChange={(event) => {
                          const nextHours = event.target.value;
                          const currentHours = Number(entries[index].hours) || 0;
                          const hoursForOtherDays = totalHours - currentHours;
                          const nextTotal = hoursForOtherDays + (Number(nextHours) || 0);
                          if (Number(nextHours) > 12) {
                            setFeedback('Daily hours cannot exceed 12.');
                            return;
                          }
                          // if (nextTotal > 40) {
                          //   setFeedback('The weekly total cannot exceed 40 hours.');
                          //   return;
                          // }
                          updateEntry(index, { hours: nextHours });
                        }}
                      />
                      <select
                        aria-label={`Entry type for ${date.toLocaleDateString()}`}
                        value={entries[index].type}
                        disabled={isWeekApproved}
                        onChange={(event) =>
                          updateEntry(index, {
                            type: event.target.value,
                            hours: '',
                            leaveType: '',
                            nonBillableReason: ''
                          })
                        }
                      >
                        <option value="billable">Billable</option>
                        <option value="non-billable">Non-Billable</option>
                        <option value="leave">Leave</option>
                      </select>
                      {entries[index].type === 'non-billable' && (
                        <textarea
                          aria-label={`Non-billable work description for ${date.toLocaleDateString()}`}
                          className="timesheet-nonbillable-reason"
                          rows={2}
                          maxLength={50}
                          value={entries[index].nonBillableReason || ''}
                          placeholder="Describe the non-billable work"
                          required={Number(entries[index].hours) > 0}
                          disabled={isWeekApproved}
                          onChange={(event) =>
                            updateEntry(index, { nonBillableReason: event.target.value })
                          }
                        />
                      )}
                      {entries[index].type === 'leave' && (
                        <select
                          aria-label={`Leave type for ${date.toLocaleDateString()}`}
                          value={entries[index].leaveType}
                          required
                          disabled={isWeekApproved}
                          onChange={(event) => updateEntry(index, { leaveType: event.target.value })}
                        >
                          <option value="">Select leave type</option>
                          <option value="annual">Annual leave</option>
                          <option value="holiday">Holiday</option>
                          <option value="sick">Sick leave</option>
                          <option value="personal">Personal leave</option>
                          <option value="unpaid">Unpaid leave</option>
                          <option value="other">Other</option>
                        </select>
                      )}
                    </div>
                  </div>
                ))}
              </div>
              <div className="timesheet-total">
                {billableHours > 0 && <span>Billable: {billableHours.toFixed(2)} hours</span>}
                {nonBillableHours > 0 && (
                  <span>Non-billable: {nonBillableHours.toFixed(2)} hours</span>
                )}
                {leaveHours > 0 && <span>Leave: {leaveHours.toFixed(2)} hours</span>}
                <span>Total: {totalHours.toFixed(2)} hours</span>
              </div>
            </section>

                    <section className="timesheet-card">
              <h2>Attachment</h2>
              <div className="timesheet-field">
                <label htmlFor="timesheet-attachment">Attach files (optional)</label>
                <input
                  id="timesheet-attachment"
                  type="file"
                  multiple
                  key={weekStart}
                  disabled={isWeekApproved || isSubmitting}
                  onChange={(event) => {
                    const selectedFiles = Array.from(event.target.files || []).map((file) => {
                      const id = attachmentIdSequence.current;
                      attachmentIdSequence.current += 1;
                      return { id, file, uploadedAttachment: null };
                    });
                    setAttachments((currentAttachments) => [
                      ...currentAttachments,
                      ...selectedFiles
                    ]);
                    event.target.value = '';
                  }}
                />
                {attachments.length > 0 && (
                  <ul className="timesheet-attachment-list" aria-label="Selected attachments">
                    {attachments.map(({ id, file, uploadedAttachment: uploadedFile }) => (
                      <li className="timesheet-attachment-item" key={id}>
                        <div className="timesheet-attachment-details">
                          <strong>{file.name}</strong>
                          {uploadedFile && <small>Uploaded; waiting to link to the timesheet.</small>}
                        </div>
                        <button
                          type="button"
                          disabled={isWeekApproved || isSubmitting || Boolean(uploadedFile)}
                          onClick={() =>
                            setAttachments((currentAttachments) =>
                              currentAttachments.filter((item) => item.id !== id)
                            )
                          }
                        >
                          {uploadedFile ? 'Uploaded' : 'Remove'}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                {selectedWeekTimesheet && (
                  <div className="timesheet-saved-attachments">
                    <strong>Attached files</strong>
                    {isLoadingSavedAttachments ? (
                      <p>Loading attachments…</p>
                    ) : savedAttachments.length > 0 ? (
                      <ul className="timesheet-attachment-list" aria-label="Saved attachments">
                        {savedAttachments.map((file) => (
                          <li className="timesheet-attachment-item" key={file.item_id}>
                            <strong>{file.item_name}</strong>
                            <button
                              type="button"
                              disabled={
                                isWeekApproved ||
                                isSubmitting ||
                                deletingAttachmentId === String(file.item_id)
                              }
                              onClick={() => handleDeleteSavedAttachment(file)}
                            >
                              {deletingAttachmentId === String(file.item_id)
                                ? 'Deleting…'
                                : 'Remove'}
                            </button>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p>No attachments uploaded for this timesheet.</p>
                    )}
                  </div>
                )}
              </div>
            </section>

            <section className="timesheet-card timesheet-notes-card">
              <h2>Notes</h2>
              <div className="timesheet-field">
                <label htmlFor="timesheet-notes">Work summary (optional)</label>
                <textarea
                  id="timesheet-notes"
                  value={notes}
                  placeholder="Add a brief summary of the work completed"
                  disabled={isWeekApproved}
                  onChange={(event) => {
                    setNotes(event.target.value);
                    clearFeedback();
                  }}
                />
              </div>
            </section>            

            {feedback && <p className="timesheet-feedback" role="status">{feedback}</p>}
            <div className="timesheet-actions">
              <button
                className="timesheet-submit"
                type="submit"
                disabled={!isEmployeeParty || isWeekApproved || isSubmitting || isLoadingTimesheets}
              >
                {isSubmitting ? 'Submitting…' : 'Submit timesheet'}
              </button>
            </div>
          </form>
        </main>
      </div>
    </section>
  );
};

export default Timesheet;
