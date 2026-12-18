import React, { useEffect, useState } from 'react';
import Sidebar from './Sidebar';
import config from './config';
import XlsxPopulate from 'xlsx-populate/browser/xlsx-populate-no-encryption.js';

const Report = () => {
  const [employees, setEmployees] = useState([]);
  const [employeesLoading, setEmployeesLoading] = useState(true);
  const [employeesError, setEmployeesError] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedEmployeeIds, setSelectedEmployeeIds] = useState([]);
  const [exportLoading, setExportLoading] = useState(false);
  const [exportError, setExportError] = useState('');

  useEffect(() => {
    window.scrollTo(0, 0);

    const loadEmployees = async () => {
      const token = localStorage.getItem('authToken');
      const headers = { 'Content-Type': 'application/json' };
      if (token) headers.Authorization = `Bearer ${token}`;

      try {
        const employeesResponse = await fetch(
          `${config.BASE_URL}/party/get-all-parties`,
          { headers }
        );
        if (!employeesResponse.ok) {
          throw new Error(`Failed to load employees (HTTP ${employeesResponse.status}).`);
        }

        const data = await employeesResponse.json();
        const employeeList = Array.isArray(data)
          ? data
          : data && Array.isArray(data.data)
            ? data.data
            : data && Array.isArray(data.parties)
              ? data.parties
              : null;

        if (!employeeList) {
          throw new Error('Unexpected employees response format.');
        }

        setEmployees(employeeList);
      } catch (requestError) {
        console.error('Error loading report employees:', requestError);
        setEmployeesError(
          requestError && requestError.message ? requestError.message : String(requestError)
        );
      } finally {
        setEmployeesLoading(false);
      }
    };

    loadEmployees();
  }, []);

  const createElement = React.createElement;

  const matchingEmployees = employees.filter((employee) => {
    const fullName = `${employee.first_name || ''} ${employee.middle_name || ''} ${employee.last_name || ''}`;
    return fullName.toLowerCase().includes(searchTerm.trim().toLowerCase());
  });

  const getEmployeeId = (employee) => (
    employee.party_id === undefined || employee.party_id === null
      ? employees.indexOf(employee)
      : employee.party_id
  );

  const matchingEmployeeIds = matchingEmployees.map(getEmployeeId);
  const allMatchingEmployeesSelected = matchingEmployeeIds.length > 0
    && matchingEmployeeIds.every((employeeId) => selectedEmployeeIds.includes(employeeId));

  const selectAllEmployees = () => {
    setSelectedEmployeeIds((currentIds) => (
      allMatchingEmployeesSelected
        ? currentIds.filter((employeeId) => !matchingEmployeeIds.includes(employeeId))
        : Array.from(new Set([...currentIds, ...matchingEmployeeIds]))
    ));
  };

  const exportSelectedEmployees = async () => {
    const selectedEmployees = employees.filter((employee) =>
      selectedEmployeeIds.includes(getEmployeeId(employee))
    );

    if (selectedEmployees.length === 0) {
      setExportError('Select at least one employee to export.');
      return;
    }

    setExportLoading(true);
    setExportError('');

    try {
      const token = localStorage.getItem('authToken');
      const headers = { 'Content-Type': 'application/json' };
      if (token) headers.Authorization = `Bearer ${token}`;

      const getRecords = async (path, label) => {
        const response = await fetch(`${config.BASE_URL}${path}`, { headers });
        if (response.status === 404) return [];
        if (!response.ok) {
          throw new Error(`Failed to load ${label} (HTTP ${response.status}).`);
        }

        const data = await response.json();
        if (Array.isArray(data)) return data;
        if (data && Array.isArray(data.data)) return data.data;
        if (data && data.data && typeof data.data === 'object') return [data.data];
        if (data && data.message) return [];
        if (data && typeof data === 'object') return [data];
        throw new Error(`Unexpected ${label} response format.`);
      };

      const getPartySsn = async (partyId) => {
        const response = await fetch(
          `${config.BASE_URL}/party/party-ssn?party_id=${partyId}`,
          { headers }
        );
        if (!response.ok) {
          throw new Error(`Failed to load employee SSN (HTTP ${response.status}).`);
        }

        const responseText = await response.text();
        let data;
        try {
          data = JSON.parse(responseText);
        } catch {
          data = responseText;
        }
        const ssn = typeof data === 'string'
          ? data
          : data && (data.ssn || data.ssn_masked);
        if (typeof ssn !== 'string' || !ssn.trim()) {
          throw new Error('The employee SSN response did not include an SSN value.');
        }
        return ssn.trim();
      };

      const detailEndpoints = [
        ['bank', '/bank/party/'],
        ['contact', '/contact/party/'],
        ['education', '/education/party/'],
        ['client', '/client/party/'],
        ['experience', '/experience/party/'],
        ['address', '/address/party/'],
        ['immigration', '/immigration/party/'],
        ['visaHistory', '/visahistory/party/']
      ];

      const rows = [];
      let currentEmployeeId;
      const formatLabel = (value) => {
        if (value.toLowerCase() === 'ssn') return 'SSN';
        return value
          .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
          .replace(/[_-]+/g, ' ')
          .replace(/\s+/g, ' ')
          .replace(/\b[a-z]/g, (letter) => letter.toUpperCase());
      };
      const appendFieldRows = (employeeName, section, record, value, field = '') => {
        const fieldName = field || 'Details';
        if (value === null || value === undefined) {
          rows.push({ employeeId: currentEmployeeId, employee: employeeName, section, record, field: fieldName, value: '' });
        } else if (Array.isArray(value)) {
          if (value.length === 0) {
            rows.push({ employeeId: currentEmployeeId, employee: employeeName, section, record, field: fieldName, value: '' });
          } else {
            value.forEach((item, index) => {
              appendFieldRows(employeeName, section, record, item, `${fieldName} ${index + 1}`);
            });
          }
        } else if (typeof value === 'object') {
          const keys = Object.keys(value).filter((key) =>
            key !== 'id'
            && !key.endsWith('_id')
            && !key.endsWith('Id')
            && !['createdby', 'assignedto'].includes(key.replace(/[^a-z0-9]/gi, '').toLowerCase())
          );
          if (keys.length === 0) {
            rows.push({ employeeId: currentEmployeeId, employee: employeeName, section, record, field: fieldName, value: '' });
          } else {
            keys.forEach((key) => {
              const label = formatLabel(key);
              appendFieldRows(
                employeeName,
                section,
                record,
                value[key],
                field ? `${field} > ${label}` : label
              );
            });
          }
        } else {
          rows.push({ employeeId: currentEmployeeId, employee: employeeName, section, record, field: fieldName, value });
        }
      };

      for (const employee of selectedEmployees) {
        currentEmployeeId = getEmployeeId(employee);
        if (employee.party_id === undefined || employee.party_id === null) {
          throw new Error('An employee is missing a party ID, so their details cannot be loaded.');
        }

        const partyId = encodeURIComponent(employee.party_id);
        const [details, partySsn] = await Promise.all([
          Promise.all(detailEndpoints.map(async ([name, endpoint]) => [
            name,
            await getRecords(`${endpoint}${partyId}`, name)
          ])),
          getPartySsn(partyId)
        ]);
        const dependents = await getRecords(
          `/dependent/dependents-by-party?party_id=${partyId}`,
          'dependents'
        );
        const dependentDetails = await Promise.all(dependents.map(async (dependent) => {
          if (dependent.dependent_id === undefined || dependent.dependent_id === null) {
            return dependent;
          }
          const dependentId = encodeURIComponent(dependent.dependent_id);
          const subDetails = await Promise.all([
            getRecords(`/contact/dependent/${dependentId}`, 'dependent contact'),
            getRecords(`/immigration/dependent/${dependentId}`, 'dependent immigration'),
            getRecords(`/visahistory/dependent/${dependentId}`, 'dependent visa history')
          ]);
          return {
            ...dependent,
            contact: subDetails[0],
            immigration: subDetails[1],
            visaHistory: subDetails[2]
          };
        }));

        const employeeName = [
          employee.first_name,
          employee.middle_name,
          employee.last_name
        ].filter(Boolean).join(' ');
        const employeeDetails = { ...employee, ssn: partySsn };
        delete employeeDetails.ssn_masked;
        appendFieldRows(employeeName, 'Employee Details', '', employeeDetails);
        details.forEach(([name, records]) => {
          records.forEach((record, index) => {
            const recordDetails = name === 'experience'
              ? {
                  ...record,
                  from_date: record.from_date
                    ?? record.fromDate
                    ?? record.start_date
                    ?? record.startDate
                    ?? record.experience_from_date
                    ?? record.experience_start_date
                    ?? '',
                  to_date: record.to_date
                    ?? record.toDate
                    ?? record.end_date
                    ?? record.endDate
                    ?? record.experience_to_date
                    ?? record.experience_end_date
                    ?? ''
                }
              : record;
            appendFieldRows(
              employeeName,
              `${formatLabel(name)} Details`,
              `Record ${index + 1}`,
              recordDetails
            );
          });
        });
        dependentDetails.forEach((dependent, index) => {
          const {
            contact: dependentContacts = [],
            immigration: dependentImmigration = [],
            visaHistory: dependentVisaHistory = [],
            ...dependentProfile
          } = dependent;
          const dependentName = [
            dependent.first_name,
            dependent.middle_name,
            dependent.last_name
          ].filter(Boolean).join(' ') || `Dependent ${index + 1}`;

          appendFieldRows(
            employeeName,
            'Dependent Details',
            dependentName,
            dependentProfile
          );
          [
            ['Contact', dependentContacts],
            ['Immigration', dependentImmigration],
            ['Visa History', dependentVisaHistory]
          ].forEach(([section, records]) => {
            records.forEach((record, recordIndex) => {
              appendFieldRows(
                employeeName,
                `Dependent ${section}`,
                `${dependentName} - Record ${recordIndex + 1}`,
                record
              );
            });
          });
        });
      }

      const safeCellValue = (value) => {
        const cellValue = value === null || value === undefined ? '' : String(value);
        return typeof value === 'string' && /^[\s]*[=+\-@]/.test(cellValue)
          ? `'${cellValue}`
          : cellValue;
      };
      const sheetRows = [];
      const employeeHeadingRows = new Set();
      const sectionHeadingRows = new Set();
      const fieldHeadingRows = new Set();
      const employeeIds = Array.from(new Set(rows.map((row) => row.employeeId)));
      employeeIds.forEach((employeeId, employeeIndex) => {
        const employeeRows = rows.filter((row) => row.employeeId === employeeId);
        const employeeName = employeeRows[0].employee;
        employeeHeadingRows.add(sheetRows.length);
        sheetRows.push([`Employee: ${employeeName}`]);

        const sections = Array.from(new Set(employeeRows.map((row) => row.section)));
        sections.forEach((section) => {
          sheetRows.push([]);
          sectionHeadingRows.add(sheetRows.length);
          sheetRows.push([section]);
          const sectionRows = employeeRows.filter((row) => row.section === section);
          const records = Array.from(new Set(sectionRows.map((row) => row.record)));
          const fields = Array.from(new Set(sectionRows.map((row) => row.field)));
          fieldHeadingRows.add(sheetRows.length);
          sheetRows.push(fields);
          records.forEach((record) => {
            const recordRows = sectionRows.filter((row) => row.record === record);
            sheetRows.push(fields.map((field) => {
              const fieldRow = recordRows.find((row) => row.field === field);
              return fieldRow ? fieldRow.value : '';
            }));
          });
        });

        if (employeeIndex < employeeIds.length - 1) {
          sheetRows.push([]);
          sheetRows.push([]);
        }
      });
      const workbook = await XlsxPopulate.fromBlankAsync();
      const worksheet = workbook.sheet(0);
      const columnCount = sheetRows.reduce((maximum, row) => Math.max(maximum, row.length), 0);
      for (let columnIndex = 0; columnIndex < columnCount; columnIndex += 1) {
        const maximumLength = sheetRows.reduce((longest, row) => {
          const value = row[columnIndex];
          return Math.max(longest, value === null || value === undefined ? 0 : String(value).length);
        }, 0);
        worksheet.column(columnIndex + 1).width(Math.min(50, Math.max(16, maximumLength + 2)));
      }

      sheetRows.forEach((row, rowIndex) => {
        row.forEach((value, columnIndex) => {
          worksheet.cell(rowIndex + 1, columnIndex + 1).value(safeCellValue(value));
        });
        if (employeeHeadingRows.has(rowIndex) && row.length > 0) {
          worksheet.cell(rowIndex + 1, 1).style({
            bold: true,
            fontSize: 16,
            fontColor: '1F1F1F'
          });
        } else if (sectionHeadingRows.has(rowIndex) && row.length > 0) {
          worksheet.cell(rowIndex + 1, 1).style({
            bold: true,
            fontSize: 13,
            fontColor: 'FFFFFF',
            fill: '4472C4'
          });
        } else if (fieldHeadingRows.has(rowIndex) && row.length > 0) {
          worksheet.range(rowIndex + 1, 1, rowIndex + 1, row.length).style({
            bold: true,
            fontSize: 12,
            fontColor: '17365D',
            fill: 'BDD7EE'
          });
        }
      });

      const blob = await workbook.outputAsync({ type: 'blob' });
      const downloadUrl = window.URL.createObjectURL(blob);
      const downloadLink = document.createElement('a');
      downloadLink.href = downloadUrl;
      downloadLink.download = `employee-report-${new Date().toISOString().slice(0, 10)}-${Date.now()}.xlsx`;
      document.body.appendChild(downloadLink);
      downloadLink.click();
      downloadLink.remove();
      window.setTimeout(() => window.URL.revokeObjectURL(downloadUrl), 1000);
    } catch (requestError) {
      console.error('Error creating employee report:', requestError);
      setExportError(
        requestError && requestError.message ? requestError.message : String(requestError)
      );
    } finally {
      setExportLoading(false);
    }
  };

  const toggleEmployeeSelection = (employeeId) => {
    setSelectedEmployeeIds((currentIds) =>
      currentIds.includes(employeeId)
        ? currentIds.filter((selectedId) => selectedId !== employeeId)
        : [...currentIds, employeeId]
    );
  };

  const headerStyle = {
    padding: '0.85rem 1rem',
    textAlign: 'left',
    color: 'white',
    fontWeight: '600'
  };

  const employeeRows = employeesLoading
    ? createElement(
        'tr',
        null,
        createElement('td', { colSpan: 4, style: { padding: '2rem', textAlign: 'center' } }, 'Loading employees...')
      )
    : employeesError
      ? createElement(
          'tr',
          null,
          createElement('td', { colSpan: 4, role: 'alert', style: { padding: '2rem', color: '#721c24' } }, employeesError)
        )
      : matchingEmployees.length === 0
        ? createElement(
            'tr',
            null,
            createElement(
              'td',
              { colSpan: 4, style: { padding: '2rem', textAlign: 'center', color: '#6c757d' } },
              searchTerm ? `No results found for "${searchTerm}"` : 'No employees found.'
            )
          )
        : matchingEmployees.map((employee) => {
            const employeeId = getEmployeeId(employee);
            const isSelected = selectedEmployeeIds.includes(employeeId);

            return createElement(
              'tr',
              {
                key: employeeId,
                onClick: () => toggleEmployeeSelection(employeeId),
                style: {
                  cursor: 'pointer',
                  backgroundColor: isSelected ? '#f0f7ff' : 'white',
                  borderBottom: '1px solid #e9ecef',
                  transition: '0.2s ease'
                },
                onMouseEnter: (event) => { event.currentTarget.style.backgroundColor = '#f0f8ff'; },
                onMouseLeave: (event) => {
                  event.currentTarget.style.backgroundColor = isSelected
                    ? '#f0f7ff'
                    : 'white';
                }
              },
              createElement('td', { style: { padding: '0.75rem 1rem', color: '#333' } }, employee.first_name || '-'),
              createElement('td', { style: { padding: '0.75rem 1rem', color: '#333' } }, employee.middle_name || '-'),
              createElement('td', { style: { padding: '0.75rem 1rem', color: '#333' } }, employee.last_name || '-'),
              createElement(
                'td',
                { style: { padding: '0.75rem 1rem', textAlign: 'center' } },
                createElement('input', {
                  type: 'checkbox',
                  checked: isSelected,
                  'aria-label': `Select ${employee.first_name || ''} ${employee.middle_name || ''} ${employee.last_name || ''}`.trim(),
                  onClick: (event) => event.stopPropagation(),
                  onChange: () => toggleEmployeeSelection(employeeId),
                  style: { width: '16px', height: '16px', cursor: 'pointer' }
                })
              )
            );
          });

  return createElement(
    'section',
    { style: { display: 'flex', paddingTop: '120px', minHeight: '100vh', backgroundColor: '#eee' } },
    createElement(Sidebar, { activePage: 'report' }),
    createElement(
      'main',
      { style: { flex: 1, minWidth: 0, padding: '0 1rem' } },
      createElement(
        'h2',
        {
          style: {
            display: 'block',
            width: 'fit-content',
            margin: '0 auto 2rem',
            color: '#333',
            fontSize: '2rem',
            fontWeight: '600',
            textAlign: 'center'
          }
        },
        'Report Home'
      ),
      exportError && createElement(
        'p',
        { role: 'alert', style: { color: '#721c24', marginBottom: '1rem' } },
        exportError
      ),
      createElement(
        'div',
        { style: { display: 'flex', justifyContent: 'flex-end', gap: '0.5rem', marginBottom: '1rem' } },
        createElement(
          'button',
          {
            type: 'button',
            onClick: selectAllEmployees,
            style: {
              padding: '0.5rem 1rem',
              backgroundColor: '#007bff',
              color: 'white',
              border: 'none',
              borderRadius: '0.25rem',
              cursor: 'pointer',
              fontSize: '0.95rem'
            }
          },
          allMatchingEmployeesSelected ? 'Deselect All' : 'Select All'
        ),
        createElement(
          'button',
          {
            type: 'button',
            onClick: exportSelectedEmployees,
            disabled: exportLoading,
            style: {
              padding: '0.5rem 1rem',
              backgroundColor: exportLoading ? '#6c757d' : '#007bff',
              color: 'white',
              border: 'none',
              borderRadius: '0.25rem',
              cursor: exportLoading ? 'wait' : 'pointer',
              fontSize: '0.95rem'
            }
          },
          exportLoading ? 'Generating...' : 'Generate'
        )
      ),
      createElement(
        'div',
        { style: { marginBottom: '1rem' } },
        createElement('input', {
          type: 'text',
          placeholder: '🔍 Search by name...',
          value: searchTerm,
          onChange: (event) => setSearchTerm(event.target.value),
          style: {
            width: '100%',
            padding: '0.75rem 1rem',
            border: '1px solid #ced4da',
            borderRadius: '0.5rem',
            fontSize: '1rem',
            boxSizing: 'border-box',
            outline: 'none',
            boxShadow: '0 1px 3px rgba(0,0,0,0.1)'
          }
        })
      ),
      createElement(
        'div',
        {
          style: {
            maxHeight: '400px',
            overflowY: 'auto',
            overflowX: 'auto',
            border: '1px solid #dee2e6',
            borderRadius: '8px',
            boxShadow: '0 2px 8px rgba(0,0,0,0.08)'
          }
        },
        createElement(
          'table',
          { style: { width: '100%', borderCollapse: 'collapse', backgroundColor: 'white' } },
          createElement(
            'thead',
            { style: { position: 'sticky', top: 0, zIndex: 1 } },
            createElement(
              'tr',
              { style: { backgroundColor: '#007bff' } },
              createElement('th', { style: headerStyle }, 'First Name'),
              createElement('th', { style: headerStyle }, 'Second Name'),
              createElement('th', { style: headerStyle }, 'Last Name'),
              createElement('th', { style: { ...headerStyle, textAlign: 'center' } }, 'Action')
            )
          ),
          createElement('tbody', null, employeeRows)
        )
      )
    )
  );
};

export default Report;
