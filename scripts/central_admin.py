#!/usr/bin/env python3
"""Admin da aba Equipe: cadastrar CPF, zerar senha, remover login.

Uso (precisa da service role do Supabase na variável SUPABASE_SERVICE_ROLE_KEY; ela não fica no repositório):
  python3 scripts/central_admin.py cpf "Rosângela"      # pede o CPF escondido e libera o primeiro acesso
  python3 scripts/central_admin.py reset                 # pede o CPF; a pessoa cria senha nova em "Primeiro acesso"
  python3 scripts/central_admin.py remover "Rosângela"   # apaga CPF e login da pessoa
O CPF é digitado sem aparecer na tela e não é gravado em lugar nenhum (só o hash, no banco).
"""
import getpass, json, os, sys, urllib.request

URL = 'https://lmycoesvfulfrtrehayn.supabase.co/rest/v1/rpc/'


def rpc(fn, body):
    key = os.environ.get('SUPABASE_SERVICE_ROLE_KEY')
    if not key:
        sys.exit('Defina SUPABASE_SERVICE_ROLE_KEY (ou rode o SQL do docs/EQUIPE.md no SQL editor do Supabase).')
    req = urllib.request.Request(URL + fn, data=json.dumps(body).encode(), method='POST', headers={
        'apikey': key, 'Authorization': 'Bearer ' + key, 'Content-Type': 'application/json'})
    try:
        with urllib.request.urlopen(req) as res:
            print(json.loads(res.read()))
    except urllib.error.HTTPError as err:
        sys.exit(err.read().decode())


def main():
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    cmd = sys.argv[1]
    if cmd == 'cpf' and len(sys.argv) == 3:
        rpc('central_admin_set_cpf', {'p_name': sys.argv[2], 'p_cpf': getpass.getpass('CPF: ')})
    elif cmd == 'reset':
        rpc('central_admin_reset_cpf', {'p_cpf': getpass.getpass('CPF: ')})
    elif cmd == 'remover' and len(sys.argv) == 3:
        rpc('central_admin_remove_cpf', {'p_name': sys.argv[2]})
    else:
        sys.exit(__doc__)


if __name__ == '__main__':
    main()
