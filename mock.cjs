// Offline OAuth fixture for test.py only
global.fetch=async url=>({json:async()=>url.endsWith('/token')?{access_token:'fixture'}:{id:'123456789',username:'Example'}})
