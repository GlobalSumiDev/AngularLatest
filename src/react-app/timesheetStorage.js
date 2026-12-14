export const getStoredUserEmail = () => {
  const storedUser = localStorage.getItem('currentUserEmail');
  if (!storedUser) return localStorage.getItem('userEmail') || '';

  try {
    return JSON.parse(storedUser).email || '';
  } catch {
    return storedUser;
  }
};
