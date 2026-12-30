'use strict';
// Inspect the live endpoint via the Win32 ACL APIs, not POSIX stat bits.
const {join}=require('node:path');
const {promisify}=require('node:util');
const run=promisify(require('node:child_process').execFile);
module.exports=async function check(endpoint){
  const shell=join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe');
  const script=[
    '$ErrorActionPreference="Stop"',
    '$sid=[Security.Principal.WindowsIdentity]::GetCurrent().User',
    'function Test-UserOnly($acl) {',
    '  $rules=$acl.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier])',
    '  if ($rules.Count -ne 1 -or !$rules[0].IdentityReference.Equals($sid) -or $rules[0].AccessControlType -ne "Allow") { throw "ACL broader than current user" }',
    '}',
    '$folder=[IO.Directory]::GetAccessControl([IO.Path]::GetDirectoryName($env:PS_TEST_ENDPOINT))',
    'if (!$folder.AreAccessRulesProtected) { throw "Parent inheritance enabled" }',
    'Test-UserOnly $folder',
    'Test-UserOnly ([IO.File]::GetAccessControl($env:PS_TEST_ENDPOINT))',
    '$pipe=[IO.Pipes.NamedPipeClientStream]::new(".", $env:PS_PIPE, [IO.Pipes.PipeDirection]::InOut)',
    'try { $pipe.Connect(3000); Test-UserOnly ($pipe.GetAccessControl()) } finally { $pipe.Dispose() }'
  ].join('\n');
  const {name}=JSON.parse(await require('node:fs/promises').readFile(endpoint,'utf8'));
  await run(shell,['-NonInteractive','-NoProfile','-Command',script],{
    env:{...process.env,PS_TEST_ENDPOINT:endpoint,PS_PIPE:name},windowsHide:true,timeout:10000
  });
  console.log('PASS: Windows ACLs on pipe, endpoint and protected directory restrict access to the current SID.');
};
